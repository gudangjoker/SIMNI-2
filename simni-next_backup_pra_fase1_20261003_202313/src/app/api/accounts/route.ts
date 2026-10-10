import { NextRequest } from 'next/server';
import { getAccountsDAL, saveAccountsDAL, updateUserAssignmentDAL } from '@/lib/dal/accounts-dal';
import { UpdateAssignmentSchema } from '@/lib/validations/account-schema';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeUserListDTO } from '@/lib/security/dto';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const data = await getAccountsDAL();
    return apiSuccess(toSafeUserListDTO(data));
  } catch (err) {
    return apiError('Gagal memuat daftar akun dari server.', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    const body = await request.json();
    const action = body.action;

    if (action === 'update_assignment') {
      const parsed = UpdateAssignmentSchema.safeParse(body.payload);
      if (!parsed.success) {
        return apiError('Data penugasan akun tidak valid.', undefined, 400);
      }
      await updateUserAssignmentDAL(parsed.data.uid, parsed.data.assignedClass, parsed.data.subject);
      const nextAccounts = await getAccountsDAL();
      return apiSuccess(toSafeUserListDTO(nextAccounts));
    }

    if (action === 'reset_accounts') {
      await saveAccountsDAL(PRESET_ACCOUNTS);
      return apiSuccess(toSafeUserListDTO(PRESET_ACCOUNTS));
    }

    return apiError(`Aksi '${action}' tidak dikenali.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses perubahan akun.', err);
  }
}
