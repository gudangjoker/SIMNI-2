import { NextResponse, NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { checkContentLength } from '@/lib/security/request-size';
import { computeCanonicalChecksum } from '@/lib/backup/backup-checksum';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';

export const dynamic = 'force-dynamic';

export interface ExportPayload {
  version: '2.0';
  exportedAt: string;
  exportedBy: string;
  scope: 'workspace' | 'full';
  checksum: string;
  data: Record<string, unknown>;
}

interface RestoreRequestBody {
  version?: string;
  scope?: 'workspace' | 'full';
  checksum?: string;
  data?: Record<string, unknown>;
}

export async function POST(req: NextRequest | Request) {
  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }
    const { session } = auth;
    if (!session) {
      return apiError('Sesi pengguna tidak valid.', undefined, 401);
    }

    const url = new URL(req.url);
    const queryScope = url.searchParams.get('scope');
    const scope: 'workspace' | 'full' = queryScope === 'full' ? 'full' : 'workspace';
    const targetWorkspaceId =
      url.searchParams.get('workspaceId') ||
      (session.assignedClass ? workspaceIdForClass(session.assignedClass) : 'ws_kelas1a');

    const { adminDatabase } = getFirebaseAdmin();
    let backupData: Record<string, unknown> = {};

    if (scope === 'full') {
      const rootSnap = await adminDatabase.ref('/').get();
      backupData = (rootSnap.val() || {}) as Record<string, unknown>;
    } else {
      const wsSnap = await adminDatabase.ref(`workspaces/${targetWorkspaceId}`).get();
      const wsVal = (wsSnap.val() || {}) as Record<string, unknown>;
      backupData = {
        workspaces: {
          [targetWorkspaceId]: wsVal,
        },
      };
    }

    const checksum = computeCanonicalChecksum(backupData);
    const payload: ExportPayload = {
      version: '2.0',
      exportedAt: new Date().toISOString(),
      exportedBy: session.uid,
      scope,
      checksum,
      data: backupData,
    };

    const timestamp = Date.now();
    const sizeBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8');

    await adminDatabase.ref(`auditLogs/backup_history/${timestamp}`).set({
      status: 'success',
      timestamp,
      sizeBytes,
      checksum,
      exportedBy: session.uid,
      scope,
    });

    return NextResponse.json({
      success: true,
      ...payload,
    });
  } catch (error) {
    return apiError('Gagal melakukan pencadangan sisi server.', error, 500);
  }
}

export async function PUT(req: NextRequest | Request) {
  const sizeError = checkContentLength(req, 20 * 1024 * 1024);
  if (sizeError) return sizeError;

  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }
    const { session } = auth;
    if (!session) {
      return apiError('Sesi pengguna tidak valid.', undefined, 401);
    }

    let body: RestoreRequestBody;
    try {
      body = (await req.json()) as RestoreRequestBody;
    } catch {
      return apiError('Format JSON tidak valid.', undefined, 400);
    }

    // 3.a Validasi versi
    if (!body || typeof body !== 'object' || !body.version || (body.version !== '1.0' && body.version !== '2.0')) {
      return apiError("Versi backup tidak didukung. Versi yang didukung: '1.0' atau '2.0'.", undefined, 400);
    }

    // 3.b Validasi checksum untuk versi 2.0
    if (body.version === '2.0') {
      if (!body.checksum || typeof body.checksum !== 'string') {
        return apiError('Field checksum wajib disertakan untuk backup versi 2.0.', undefined, 400);
      }
      if (!body.data || typeof body.data !== 'object') {
        return apiError('Data backup tidak boleh kosong.', undefined, 400);
      }
      const computedChecksum = computeCanonicalChecksum(body.data);
      if (computedChecksum !== body.checksum) {
        return apiError('Integritas file backup rusak (checksum mismatch).', undefined, 400);
      }
    }

    // 3.c Validasi struktur minimum
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return apiError('Data backup tidak boleh kosong.', undefined, 400);
    }

    const workspacesMap: Record<string, unknown> = {};

    if (body.data.workspaces && typeof body.data.workspaces === 'object' && !Array.isArray(body.data.workspaces)) {
      Object.assign(workspacesMap, body.data.workspaces);
    } else {
      for (const [key, val] of Object.entries(body.data)) {
        if (key.startsWith('ws_') || key === 'default' || key.toLowerCase().includes('kelas')) {
          workspacesMap[key] = val;
        }
      }
      if (Object.keys(workspacesMap).length === 0) {
        if ('settings' in body.data || 'academicYears' in body.data) {
          workspacesMap['default'] = body.data;
        }
      }
    }

    if (Object.keys(workspacesMap).length === 0) {
      return apiError('Data backup harus memuat setidaknya satu workspace yang valid.', undefined, 400);
    }

    const WORKSPACE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
    const ALLOWED_TOP_LEVEL_KEYS = new Set(['workspaces', 'administrativeOperations']);

    for (const [wsId, wsVal] of Object.entries(workspacesMap)) {
      if (!WORKSPACE_ID_REGEX.test(wsId)) {
        return apiError(`ID workspace '${wsId}' tidak valid.`, undefined, 400);
      }
      if (!wsVal || typeof wsVal !== 'object') {
        return apiError(`Struktur workspace '${wsId}' tidak valid.`, undefined, 400);
      }
      const ws = wsVal as Record<string, unknown>;
      const hasSettingsIdentity =
        ws.settings &&
        typeof ws.settings === 'object' &&
        'identity' in (ws.settings as Record<string, unknown>);
      const hasAcademicYears =
        ws.academicYears &&
        typeof ws.academicYears === 'object' &&
        Object.keys(ws.academicYears as Record<string, unknown>).length > 0;

      if (!hasSettingsIdentity && !hasAcademicYears) {
        return apiError(
          `Workspace '${wsId}' harus memuat node 'settings/identity' atau 'academicYears' yang valid.`,
          undefined,
          400
        );
      }
    }

    const { adminDatabase } = getFirebaseAdmin();

    // 4. Pre-restore snapshot (exclude academicArchives & auditLogs to prevent exponential 2^N RTDB growth)
    const preRestoreTimestamp = Date.now();
    const currentSnap = await adminDatabase.ref('/').get();
    const rawCurrentData = (currentSnap.val() || {}) as Record<string, unknown>;
    const sanitizedSnapshotData: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(rawCurrentData)) {
      if (key !== 'academicArchives' && key !== 'auditLogs') {
        sanitizedSnapshotData[key] = val;
      }
    }

    await adminDatabase.ref(`academicArchives/pre_restore_${preRestoreTimestamp}`).set({
      timestamp: preRestoreTimestamp,
      initiatedBy: session.uid,
      data: sanitizedSnapshotData,
    });

    // 5. Terapkan data baru ke RTDB secara atomik (multi-path update jika tersedia) dengan whitelist top-level keys
    const updates: Record<string, unknown> = {};
    if (body.data.workspaces && typeof body.data.workspaces === 'object') {
      for (const [wsId, wsVal] of Object.entries(body.data.workspaces as Record<string, unknown>)) {
        if (!WORKSPACE_ID_REGEX.test(wsId)) {
          return apiError(`ID workspace '${wsId}' tidak valid.`, undefined, 400);
        }
        updates[`workspaces/${wsId}`] = wsVal;
      }
      for (const [topKey, topVal] of Object.entries(body.data)) {
        if (topKey !== 'workspaces' && ALLOWED_TOP_LEVEL_KEYS.has(topKey)) {
          updates[topKey] = topVal;
        }
      }
    } else {
      for (const [wsId, wsVal] of Object.entries(workspacesMap)) {
        updates[`workspaces/${wsId}`] = wsVal;
      }
    }

    const rootRef = adminDatabase.ref('/');
    if (typeof rootRef.update === 'function') {
      await rootRef.update(updates);
    } else {
      for (const [path, val] of Object.entries(updates)) {
        await adminDatabase.ref(path).set(val);
      }
    }

    // 6. Catat riwayat restore
    const restoreTimestamp = Date.now();
    await adminDatabase.ref(`auditLogs/restore_history/${restoreTimestamp}`).set({
      status: 'success',
      restoredAt: new Date(restoreTimestamp).toISOString(),
      restoredBy: session.uid,
      version: body.version,
      checksum: body.checksum || null,
      preRestoreSnapshotPath: `academicArchives/pre_restore_${preRestoreTimestamp}`,
    });

    return apiSuccess({
      restored: true,
      version: body.version,
      preRestoreSnapshotPath: `academicArchives/pre_restore_${preRestoreTimestamp}`,
      timestamp: restoreTimestamp,
    });
  } catch (error) {
    return apiError('Gagal memulihkan database dari backup.', error, 500);
  }
}
