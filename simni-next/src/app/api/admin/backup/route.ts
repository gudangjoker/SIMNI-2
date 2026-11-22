import { NextResponse, NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { requireAuth, invalidateAccountsCache } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { checkContentLength } from '@/lib/security/request-size';
import { computeCanonicalChecksum } from '@/lib/backup/backup-checksum';
import { workspaceIdForClass, isValidWorkspaceId } from '@/lib/auth/workspace-registry';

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

    if (!isValidWorkspaceId(targetWorkspaceId)) {
      return apiError(`Parameter workspaceId '${targetWorkspaceId}' tidak valid atau tidak terdaftar.`, undefined, 400);
    }

    const { adminDatabase } = getFirebaseAdmin();
    let backupData: Record<string, unknown> = {};

    if (scope === 'full') {
      const rootSnap = await adminDatabase.ref('/').get();
      const rawRoot = (rootSnap.val() || {}) as Record<string, unknown>;
      backupData = { ...rawRoot };
      if (backupData.administrativeOperations && typeof backupData.administrativeOperations === 'object') {
        const adminOps = { ...(backupData.administrativeOperations as Record<string, unknown>) };
        delete adminOps.otp;
        delete adminOps.verifiedOtpTokens;
        delete adminOps.rateLimits;
        delete adminOps.invites;
        delete adminOps.processedMutations;
        backupData.administrativeOperations = adminOps;
      }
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

    // 3.b Validasi checksum wajib tanpa syarat versi
    if (!body.checksum || typeof body.checksum !== 'string') {
      return apiError('Field checksum wajib disertakan untuk memverifikasi integritas backup.', undefined, 400);
    }
    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return apiError('Data backup tidak boleh kosong.', undefined, 400);
    }
    const computedChecksum = computeCanonicalChecksum(body.data);
    if (computedChecksum !== body.checksum) {
      return apiError('Integritas file backup rusak (checksum mismatch).', undefined, 400);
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
      if (!WORKSPACE_ID_REGEX.test(wsId) || (wsId !== 'default' && !isValidWorkspaceId(wsId))) {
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
    const EPHEMERAL_ADMIN_OPS_KEYS = new Set([
      'otp',
      'verifiedOtpTokens',
      'rateLimits',
      'invites',
      'processedMutations'
    ]);

    const extractUsersList = (rawUsers: unknown): Array<Record<string, unknown>> => {
      if (!rawUsers) return [];
      if (Array.isArray(rawUsers)) return rawUsers.filter((u) => Boolean(u && typeof u === 'object')) as Array<Record<string, unknown>>;
      if (typeof rawUsers === 'object') {
        return Object.values(rawUsers as Record<string, unknown>).filter(
          (u) => Boolean(u && typeof u === 'object')
        ) as Array<Record<string, unknown>>;
      }
      return [];
    };

    const existingAdminOps =
      rawCurrentData.administrativeOperations && typeof rawCurrentData.administrativeOperations === 'object'
        ? (rawCurrentData.administrativeOperations as Record<string, unknown>)
        : {};
    let existingRawUsers: unknown =
      existingAdminOps.accounts && typeof existingAdminOps.accounts === 'object'
        ? (existingAdminOps.accounts as Record<string, unknown>).users
        : undefined;
    if (existingRawUsers === undefined) {
      try {
        const existingUsersSnap = await adminDatabase.ref('administrativeOperations/accounts/users').get();
        if (existingUsersSnap.exists()) {
          existingRawUsers = existingUsersSnap.val();
        }
      } catch {
        // Fallback if mock does not have accounts/users path
      }
    }
    const existingUsersByUid = new Map<string, Record<string, unknown>>();
    for (const u of extractUsersList(existingRawUsers)) {
      if (typeof u.uid === 'string' && u.uid) {
        existingUsersByUid.set(u.uid, u);
      }
    }

    const enforceMonotonicAccountsUsers = (accountsNode: Record<string, unknown>): Record<string, unknown> => {
      if (!('users' in accountsNode) || !accountsNode.users || typeof accountsNode.users !== 'object') {
        return accountsNode;
      }
      const rawUsers = accountsNode.users;
      const bumpUserSv = (restoredUser: Record<string, unknown>): Record<string, unknown> => {
        const uid = typeof restoredUser.uid === 'string' ? restoredUser.uid : '';
        const existingUser = uid ? existingUsersByUid.get(uid) : undefined;
        const monotonicSv =
          Math.max(
            Number(existingUser?.sessionVersion || 1),
            Number(restoredUser?.sessionVersion || 1)
          ) + 1;
        return {
          ...restoredUser,
          sessionVersion: monotonicSv
        };
      };

      if (Array.isArray(rawUsers)) {
        return {
          ...accountsNode,
          users: rawUsers.map((u) =>
            u && typeof u === 'object' ? bumpUserSv(u as Record<string, unknown>) : u
          )
        };
      }

      const bumpedRecord: Record<string, unknown> = {};
      for (const [k, u] of Object.entries(rawUsers as Record<string, unknown>)) {
        bumpedRecord[k] =
          u && typeof u === 'object' ? bumpUserSv(u as Record<string, unknown>) : u;
      }
      return {
        ...accountsNode,
        users: bumpedRecord
      };
    };

    const updates: Record<string, unknown> = {};
    if (body.data.workspaces && typeof body.data.workspaces === 'object') {
      for (const [wsId, wsVal] of Object.entries(body.data.workspaces as Record<string, unknown>)) {
        if (!WORKSPACE_ID_REGEX.test(wsId) || !isValidWorkspaceId(wsId)) {
          return apiError(`ID workspace '${wsId}' tidak valid.`, undefined, 400);
        }
        updates[`workspaces/${wsId}`] = wsVal;
      }
      for (const [topKey, topVal] of Object.entries(body.data)) {
        if (topKey !== 'workspaces' && ALLOWED_TOP_LEVEL_KEYS.has(topKey)) {
          if (topKey === 'administrativeOperations' && topVal && typeof topVal === 'object' && !Array.isArray(topVal)) {
            for (const [subKey, subVal] of Object.entries(topVal as Record<string, unknown>)) {
              if (EPHEMERAL_ADMIN_OPS_KEYS.has(subKey)) {
                continue;
              }
              if (!WORKSPACE_ID_REGEX.test(subKey)) {
                return apiError(`Sub-path administrativeOperations '${subKey}' tidak valid.`, undefined, 400);
              }
              if (subKey === 'accounts' && subVal && typeof subVal === 'object' && !Array.isArray(subVal)) {
                updates[`administrativeOperations/${subKey}`] = enforceMonotonicAccountsUsers(
                  subVal as Record<string, unknown>
                );
              } else {
                updates[`administrativeOperations/${subKey}`] = subVal;
              }
            }
          } else {
            updates[topKey] = topVal;
          }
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

    if (typeof invalidateAccountsCache === 'function') {
      invalidateAccountsCache();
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
