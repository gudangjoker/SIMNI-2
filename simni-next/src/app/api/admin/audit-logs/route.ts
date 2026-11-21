import { NextRequest } from 'next/server';
import { getAuditLogs } from '@/lib/audit/audit-service';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { isValidWorkspaceId } from '@/lib/auth/workspace-registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    const { searchParams } = new URL(req.url);
    const parsedLimit = parseInt(searchParams.get('limit') || '100', 10);
    const limit = Math.min(500, Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 100));
    const workspaceId = searchParams.get('workspaceId') || 'admin-kelas-3a';

    if (!isValidWorkspaceId(workspaceId)) {
      return apiError(`Parameter workspaceId '${workspaceId}' tidak valid atau tidak terdaftar.`, undefined, 400);
    }

    const logs = await getAuditLogs(workspaceId, limit);
    return apiSuccess(logs);
  } catch (err: unknown) {
    return apiError('Gagal memuat log audit administratif.', err, 500);
  }
}
