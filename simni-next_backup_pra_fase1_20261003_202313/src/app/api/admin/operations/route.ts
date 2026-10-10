import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const AdminOperationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('sync_identity'),
    workspaceId: z.string().min(1),
    operationId: z.string().min(1),
    accounts: z.array(
      z.object({
        uid: z.string().min(1),
        name: z.string().min(1),
        email: z.string().email(),
        role: z.enum(['superuser', 'guru_kelas', 'guru_mapel']),
        assignedClass: z.string().min(1),
        subject: z.string().optional()
      })
    ).min(1)
  }),
  z.object({
    action: z.literal('archive_academic_year'),
    workspaceId: z.string().min(1),
    operationId: z.string().min(1),
    academicYear: z.string().min(4)
  }),
  z.object({
    action: z.literal('purge_workspace_temp'),
    workspaceId: z.string().min(1),
    operationId: z.string().min(1),
    cutoffTimestamp: z.number().positive()
  })
]);

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const body = await req.json();
    const parsed = AdminOperationSchema.safeParse(body);

    if (!parsed.success) {
      return apiError('Parameter operasi administratif tidak valid atau aksi tidak diizinkan.', parsed.error.format(), 400);
    }

    const { action, workspaceId, operationId } = parsed.data;
    const { adminDatabase } = getFirebaseAdmin();

    // Two-Phase Commit Step 1: Write reservation marker
    const opRef = adminDatabase.ref(`administrativeOperations/${workspaceId}/${operationId}`);
    await opRef.set({
      action,
      status: 'pending',
      timestamp: Date.now(),
      initiatedBy: auth.session?.uid || 'superuser'
    });

    // Step 2: Allowlisted Command Execution (NO generic arbitrary updates permitted)
    if (parsed.data.action === 'sync_identity') {
      const sanitizedAccounts = parsed.data.accounts;
      await adminDatabase.ref(`workspaces/${workspaceId}/accounts`).set(sanitizedAccounts);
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
    }

    // Step 3: Write audit receipt and mark completed
    await opRef.update({
      status: 'completed',
      completedAt: Date.now()
    });

    const auditRef = adminDatabase.ref(`auditLogs/${workspaceId}/${operationId}`);
    await auditRef.set({
      action,
      operationId,
      status: 'committed',
      timestamp: Date.now(),
      actorUid: auth.session?.uid || 'unknown',
      actorName: auth.session?.name || 'Superuser',
      actorRole: auth.session?.role || 'superuser'
    });

    return apiSuccess({ operationId, action, status: 'completed' });
  } catch (err: unknown) {
    return apiError('Operasi administratif gagal diproses.', err, 500);
  }
}
