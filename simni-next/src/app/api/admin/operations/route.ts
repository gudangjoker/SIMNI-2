import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { isValidWorkspaceId } from '@/lib/auth/workspace-registry';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const OperationIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/, 'Format operationId harus 8-64 karakter alfanumerik, _, -');

const AdminOperationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('sync_identity'),
    workspaceId: z.string().refine(isValidWorkspaceId, { message: 'Workspace ID tidak terdaftar.' }),
    operationId: OperationIdSchema,
    accounts: z.array(
      z.object({
        uid: z.string().min(1).max(64),
        name: z.string().min(1).max(200),
        email: z.string().email().max(150),
        role: z.enum(['superuser', 'kepala_sekolah', 'operator', 'guru_kelas', 'guru_mapel']),
        assignedClass: z.string().min(1).max(20),
        subject: z.string().max(50).optional(),
        assignedGradeLevel: z.enum(['1-3', '4-6', 'all']).optional()
      })
    ).min(1).max(100)
  }),
  z.object({
    action: z.literal('archive_academic_year'),
    workspaceId: z.string().refine(isValidWorkspaceId, { message: 'Workspace ID tidak terdaftar.' }),
    operationId: OperationIdSchema,
    academicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY')
  }),
  z.object({
    action: z.literal('purge_workspace_temp'),
    workspaceId: z.string().refine(isValidWorkspaceId, { message: 'Workspace ID tidak terdaftar.' }),
    operationId: OperationIdSchema,
    cutoffTimestamp: z.number().positive()
  }),
  z.object({
    action: z.literal('purge_processed_mutations'),
    workspaceId: z.string().refine(isValidWorkspaceId, { message: 'Workspace ID tidak terdaftar.' }),
    operationId: OperationIdSchema,
    cutoffTimestamp: z.number().positive().optional()
  })
]);

export async function POST(req: Request) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    const requestId = getOrGenerateCorrelationId(req);
    const body = await req.json();
    const parsed = AdminOperationSchema.safeParse(body);

    if (!parsed.success) {
      return apiError('Parameter operasi administratif tidak valid atau aksi tidak diizinkan.', parsed.error.format(), 400);
    }

    const { action, workspaceId, operationId } = parsed.data;
    const { adminDatabase } = getFirebaseAdmin();

    const opRef = adminDatabase.ref(`administrativeOperations/${workspaceId}/${operationId}`);
    const existingSnap = await opRef.get();
    if (existingSnap.exists()) {
      return apiError('Operation ID sudah ada atau pernah diproses sebelumnya. Gunakan operationId baru.', undefined, 409);
    }

    // Step 1: Write reservation marker
    await opRef.set({
      action,
      status: 'pending',
      timestamp: Date.now(),
      initiatedBy: auth.session?.uid || 'superuser'
    });

    // Step 2: Allowlisted Command Execution
    if (parsed.data.action === 'sync_identity') {
      const sanitizedAccounts = parsed.data.accounts;
      // Single authoritative store for users: administrativeOperations/accounts/users
      await adminDatabase.ref('administrativeOperations/accounts/users').set(sanitizedAccounts);
    } else if (parsed.data.action === 'archive_academic_year') {
      const { academicYear } = parsed.data;
      const sanitizedYear = academicYear.replace(/\//g, '_');
      const sourceRef = adminDatabase.ref(`workspaces/${workspaceId}/academicYears/${sanitizedYear}`);
      const snapshot = await sourceRef.get();
      if (snapshot.exists()) {
        const archiveRef = adminDatabase.ref(`academicArchives/${workspaceId}/${sanitizedYear}`);
        await archiveRef.set({
          archivedAt: Date.now(),
          archivedBy: auth.session?.uid,
          data: snapshot.val()
        });
      }
    } else if (parsed.data.action === 'purge_workspace_temp') {
      const { cutoffTimestamp } = parsed.data;
      const opsRef = adminDatabase.ref(`administrativeOperations/${workspaceId}`);
      const snapshot = await opsRef.orderByChild('timestamp').endAt(cutoffTimestamp).get();
      if (snapshot.exists()) {
        const toDelete: Record<string, null> = {};
        snapshot.forEach((child) => {
          if (child.key && child.key !== operationId) {
            toDelete[child.key] = null;
          }
        });
        if (Object.keys(toDelete).length > 0) {
          await opsRef.update(toDelete);
        }
      }
    } else if (parsed.data.action === 'purge_processed_mutations') {
      const cutoff = parsed.data.cutoffTimestamp || (Date.now() - 30 * 24 * 60 * 60 * 1000);
      const mutationsRef = adminDatabase.ref('administrativeOperations/processedMutations');
      const snap = await mutationsRef.get();
      if (snap.exists()) {
        const toDelete: Record<string, null> = {};
        snap.forEach((child) => {
          const val = child.val();
          const ts = val?.startedAt || val?.completedAt || val?.processedAt;
          if (ts && ts < cutoff) {
            toDelete[child.key!] = null;
          }
        });
        if (Object.keys(toDelete).length > 0) {
          await mutationsRef.update(toDelete);
        }
      }
    }

    // Step 3: Mark completed
    await opRef.update({
      status: 'completed',
      completedAt: Date.now()
    });

    await logAuditEvent({
      requestId,
      actorUid: auth.session?.uid || 'unknown',
      actorName: auth.session?.name || 'Superuser',
      actorRole: 'superuser',
      action: action === 'sync_identity' ? 'ADMIN_SYNC_IDENTITY' : action === 'archive_academic_year' ? 'ADMIN_ARCHIVE_YEAR' : 'ADMIN_OPERATION',
      workspaceId,
      targetEntity: 'operation',
      targetId: operationId,
      status: 'success',
      details: { action }
    });

    return apiSuccess({ operationId, action, status: 'completed' });
  } catch (err: unknown) {
    return apiError('Operasi administratif gagal diproses.', err, 500);
  }
}
