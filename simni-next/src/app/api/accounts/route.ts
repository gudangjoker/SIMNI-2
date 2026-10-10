import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import { getAccountsDAL, saveAccountsDAL, updateUserAssignmentDAL } from '@/lib/dal/accounts-dal';
import { UpdateAssignmentSchema } from '@/lib/validations/account-schema';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
import { requireAuth, _clearAccountsCacheForTesting } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeUserListDTO } from '@/lib/security/dto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { workspaceIdForClass, workspaceIdForSpecialist } from '@/lib/auth/workspace-registry';
import { DalError } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const data = await getAccountsDAL();
    return apiSuccess(toSafeUserListDTO(data));
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal memuat daftar akun dari server.', err);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ['superuser', 'operator']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const action = body.action;

      if (action === 'update_assignment') {
        const parsed = UpdateAssignmentSchema.safeParse(body.payload);
        if (!parsed.success) {
          return apiError('Data penugasan akun tidak valid.', undefined, 400);
        }

        // Boundary Operator: Operator tidak boleh memodifikasi akun Superuser atau Kepala Sekolah
        if (auth.session?.role === 'operator') {
          const currentAccounts = await getAccountsDAL();
          const targetAcc = currentAccounts.find((a) => a.uid === parsed.data.uid);
          if (targetAcc && (targetAcc.role === 'superuser' || targetAcc.role === 'kepala_sekolah')) {
            return apiError('Akses ditolak: Operator tidak berwenang mengubah penugasan akun Superuser atau Kepala Sekolah.', undefined, 403);
          }
        }

        await updateUserAssignmentDAL(
          parsed.data.uid,
          parsed.data.assignedClass,
          parsed.data.subject,
          parsed.data.assignedGradeLevel
        );
        _clearAccountsCacheForTesting();
        const nextAccounts = await getAccountsDAL();
        const updatedUser = nextAccounts.find((a) => a.uid === parsed.data.uid);

        if (updatedUser) {
          try {
            const { adminAuth } = getFirebaseAdmin();
            const wsId =
              updatedUser.role === 'guru_mapel' && updatedUser.subject
                ? workspaceIdForSpecialist(updatedUser.subject, updatedUser.assignedGradeLevel)
                : updatedUser.role === 'operator'
                ? 'ws_admin'
                : workspaceIdForClass(updatedUser.assignedClass);
            await adminAuth.setCustomUserClaims(updatedUser.uid, {
              role: updatedUser.role,
              workspaceId: wsId,
              assignedClass: updatedUser.assignedClass,
              subject: updatedUser.subject || null,
              gradeLevel: updatedUser.assignedGradeLevel || null
            });
            await adminAuth.revokeRefreshTokens(updatedUser.uid);
          } catch (claimsErr) {
            console.warn('[Accounts API] Gagal memperbarui custom claims/revoke tokens:', claimsErr);
          }
        }

        return apiSuccess(toSafeUserListDTO(nextAccounts));
      }

      if (action === 'create_invite') {
        const slot = typeof body.slot === 'string' && body.slot.trim() ? body.slot.trim() : '1A';
        const cleanSlot = slot.replace(/\s+/g, '');
        const rawCode = `INV-${randomBytes(3).toString('hex').toUpperCase()}-${cleanSlot}`;
        const codeHash = createHash('sha256').update(rawCode).digest('hex');

        const { adminDatabase } = getFirebaseAdmin();
        const invitePath = `administrativeOperations/invites/${codeHash}`;
        await adminDatabase.ref(invitePath).set({
          code: rawCode,
          codeHash,
          slot,
          isUsed: false,
          createdBy: auth.session?.uid || 'superuser',
          createdAt: Date.now(),
          expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
        });

        return apiSuccess({ code: rawCode, slot, expiresInDays: 7 });
      }

      if (action === 'reset_accounts') {
        if (auth.session?.role !== 'superuser') {
          return apiError('Akses ditolak: Hanya Superuser yang berwenang mereset seluruh akun ke konfigurasi default.', undefined, 403);
        }
        await saveAccountsDAL(PRESET_ACCOUNTS);
        _clearAccountsCacheForTesting();
        return apiSuccess(toSafeUserListDTO(PRESET_ACCOUNTS));
      }

      return apiError(`Aksi '${action}' tidak dikenali.`, undefined, 400);
    } catch (err: unknown) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Konflik versi data') || msg.includes('409') || msg.startsWith('CONFLICT_VERSION')) {
        return apiError(msg, undefined, 409);
      }
      return apiError('Gagal memproses perubahan akun.', err);
    }
  });
}
