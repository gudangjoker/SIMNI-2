import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import { getAccountsDAL, saveAccountsDAL, updateUserAssignmentDAL } from '@/lib/dal/accounts-dal';
import { UpdateAssignmentSchema } from '@/lib/validations/account-schema';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
import { requireAuth, invalidateAccountsCache, _clearAccountsCacheForTesting } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeUserListDTO } from '@/lib/security/dto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { workspaceIdForClass, workspaceIdForSpecialist } from '@/lib/auth/workspace-registry';
import { DalError } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { ClassId, SpecialistSubject, UserRole, UserSession } from '@/types/auth';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const ALLOWED_INVITE_SLOTS = new Set([
  '1A', '1B', '2A', '2B', '3A', '3B',
  '4A', '4B', '5A', '5B', '6A', '6B',
  'PJOK', 'PAI', 'Komputer', 'Bahasa Inggris', 'Bahasa Arab', 'BTQ', 'Tahfidz',
  'Bahasa Sunda', 'Seni Musik', 'Seni Rupa',
  'Operator', 'Kepala Sekolah'
]);

const SetRegistrationStatusSchema = z.object({
  action: z.literal('set_registration_status'),
  open: z.boolean()
});

const ApproveRegistrationSchema = z.object({
  action: z.literal('approve_registration'),
  regId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Format regId tidak valid'),
  assignedGradeLevel: z.enum(['1-3', '4-6', 'all']).optional()
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser', 'operator', 'kepala_sekolah']);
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
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request, ['superuser', 'operator']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  const requestId = getOrGenerateCorrelationId(request);

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const action = body.action;

      if (action === 'update_assignment') {
        const parsed = UpdateAssignmentSchema.safeParse(body.payload);
        if (!parsed.success) {
          return apiError('Data penugasan akun tidak valid.', undefined, 400);
        }

        // Boundary Operator: Operator tidak boleh memodifikasi akun diri sendiri, sesama Operator, Superuser, atau Kepala Sekolah
        if (auth.session?.role === 'operator') {
          if (parsed.data.uid === auth.session.uid) {
            return apiError('Akses ditolak: Operator tidak berwenang mengubah penugasan akun sendiri.', undefined, 403);
          }
          const currentAccounts = await getAccountsDAL();
          const targetAcc = currentAccounts.find((a) => a.uid === parsed.data.uid);
          if (
            targetAcc &&
            (targetAcc.role === 'superuser' ||
              targetAcc.role === 'kepala_sekolah' ||
              targetAcc.role === 'operator')
          ) {
            return apiError('Akses ditolak: Operator tidak berwenang mengubah penugasan akun Superuser, Kepala Sekolah, atau sesama Operator.', undefined, 403);
          }
        }

        await updateUserAssignmentDAL(
          parsed.data.uid,
          parsed.data.assignedClass,
          parsed.data.subject,
          parsed.data.assignedGradeLevel
        );
        invalidateAccountsCache();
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

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Admin',
          actorRole: auth.session?.role || 'superuser',
          action: 'ADMIN_SYNC_IDENTITY',
          workspaceId: 'ws_admin',
          targetEntity: 'user',
          targetId: parsed.data.uid,
          status: 'success',
          details: {
            action: 'update_assignment',
            assignedClass: parsed.data.assignedClass,
            subject: parsed.data.subject,
            assignedGradeLevel: parsed.data.assignedGradeLevel
          }
        });

        return apiSuccess(toSafeUserListDTO(nextAccounts));
      }

      if (action === 'create_invite') {
        const slot = typeof body.slot === 'string' && body.slot.trim() ? body.slot.trim() : '1A';
        if (!ALLOWED_INVITE_SLOTS.has(slot)) {
          return apiError('Penugasan slot undangan tidak valid.', undefined, 400);
        }
        if (auth.session?.role === 'operator' && (slot === 'Operator' || slot === 'Kepala Sekolah')) {
          return apiError('Akses ditolak: Operator hanya berwenang membuat undangan slot guru kelas atau guru mapel.', undefined, 403);
        }
        const cleanSlot = slot.replace(/\s+/g, '');
        const rawCode = `INV-${randomBytes(8).toString('hex').toUpperCase()}-${cleanSlot}`;
        const codeHash = createHash('sha256').update(rawCode).digest('hex');

        const { adminDatabase } = getFirebaseAdmin();
        const invitePath = `administrativeOperations/invites/${codeHash}`;
        await adminDatabase.ref(invitePath).set({
          codeHash,
          slot,
          isUsed: false,
          createdBy: auth.session?.uid || 'superuser',
          createdAt: Date.now(),
          expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000
        });

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Admin',
          actorRole: auth.session?.role || 'superuser',
          action: 'ADMIN_OPERATION',
          workspaceId: 'ws_admin',
          status: 'success',
          details: { action: 'create_invite', slot }
        });

        return apiSuccess({ code: rawCode, slot, expiresInDays: 7 });
      }

      if (action === 'set_registration_status') {
        const parsed = SetRegistrationStatusSchema.safeParse({
          action: 'set_registration_status',
          open: body.open ?? body.payload?.open
        });
        if (!parsed.success) {
          return apiError('Parameter status pendaftaran tidak valid.', undefined, 400);
        }

        const { adminDatabase } = getFirebaseAdmin();
        await adminDatabase
          .ref('administrativeOperations/settings/registrationOpen')
          .set(parsed.data.open);

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Admin',
          actorRole: auth.session?.role || 'superuser',
          action: 'ADMIN_OPERATION',
          workspaceId: 'ws_admin',
          status: 'success',
          details: { action: 'set_registration_status', registrationOpen: parsed.data.open }
        });

        return apiSuccess({ registrationOpen: parsed.data.open });
      }

      if (action === 'approve_registration') {
        const parsed = ApproveRegistrationSchema.safeParse({
          action: 'approve_registration',
          regId: body.regId ?? body.payload?.regId,
          assignedGradeLevel: body.assignedGradeLevel ?? body.payload?.assignedGradeLevel
        });
        if (!parsed.success) {
          return apiError('Parameter regId persetujuan pendaftaran tidak valid.', undefined, 400);
        }

        const { regId } = parsed.data;
        const { adminDatabase } = getFirebaseAdmin();
        const regRef = adminDatabase.ref(`administrativeOperations/pendingRegistrations/${regId}`);
        const regSnap = await regRef.get();
        const currentAccounts = await getAccountsDAL();
        const existingAccountIdx = currentAccounts.findIndex(
          (a) =>
            a.uid === regId ||
            (a as unknown as { registrationId?: string }).registrationId === regId
        );

        if (!regSnap.exists() && existingAccountIdx === -1) {
          return apiError('Permohonan pendaftaran guru tidak ditemukan.', undefined, 404);
        }

        let approvedUid = regId;
        if (regSnap.exists()) {
          const regData = (regSnap.val() || {}) as Record<string, unknown>;
          approvedUid = typeof regData.uid === 'string' && regData.uid ? regData.uid : regId;

          if (regData.status === 'approved') {
            return apiError('Permohonan pendaftaran ini sudah disetujui sebelumnya.', undefined, 409);
          }

          const slotStr = typeof regData.slot === 'string' ? regData.slot.trim() : '1A';
          const specialistSubjects = new Set([
            'PJOK', 'PAI', 'Komputer', 'Bahasa Inggris', 'Bahasa Arab',
            'BTQ', 'Tahfidz', 'Bahasa Sunda', 'Seni Musik', 'Seni Rupa'
          ]);
          const role: UserRole =
            slotStr === 'Kepala Sekolah'
              ? 'kepala_sekolah'
              : slotStr === 'Operator'
              ? 'operator'
              : specialistSubjects.has(slotStr)
              ? 'guru_mapel'
              : 'guru_kelas';

          if (auth.session?.role === 'operator') {
            if (role !== 'guru_kelas' && role !== 'guru_mapel') {
              return apiError('Akses ditolak: Operator hanya berwenang menyetujui permohonan guru kelas atau guru mapel.', undefined, 403);
            }
            const regEmail = typeof regData.email === 'string' ? regData.email.trim().toLowerCase() : '';
            const linkedAccounts = currentAccounts.filter(
              (a) =>
                a.uid === approvedUid ||
                (regEmail && a.email && a.email.toLowerCase() === regEmail)
            );
            const hasPrivilegedLink = linkedAccounts.some(
              (a) =>
                a.role === 'superuser' ||
                a.role === 'kepala_sekolah' ||
                a.role === 'operator'
            );
            if (hasPrivilegedLink) {
              return apiError('Akses ditolak: Operator tidak berwenang menyetujui permohonan yang tertaut ke akun Superuser, Kepala Sekolah, atau Operator.', undefined, 403);
            }
            const hasNonPendingLink = linkedAccounts.some((a) => a.status !== 'pending_approval');
            if (hasNonPendingLink) {
              return apiError('Akses ditolak: Operator hanya berwenang menyetujui permohonan yang tertaut ke akun berstatus pending_approval.', undefined, 403);
            }
          }

          const assignedGradeLevel = parsed.data.assignedGradeLevel;
          if (role === 'guru_mapel' && !assignedGradeLevel) {
            return apiError(
              'Jenjang tugas (assignedGradeLevel) wajib diisi untuk persetujuan guru mapel.',
              undefined,
              400
            );
          }

          await regRef.set({
            ...regData,
            status: 'approved',
            approvedBy: auth.session?.uid || 'superuser',
            approvedAt: new Date().toISOString()
          });

          const assignedClass: ClassId = (
            slotStr === 'Kepala Sekolah' || slotStr === 'Operator'
              ? '1A'
              : specialistSubjects.has(slotStr)
              ? slotStr === 'PJOK' || slotStr === 'PAI'
                ? slotStr
                : '1A'
              : slotStr
          ) as ClassId;
          const subject = specialistSubjects.has(slotStr)
            ? (slotStr as SpecialistSubject)
            : undefined;

          const matchedByUidOrEmailIdx = currentAccounts.findIndex(
            (a) =>
              a.uid === approvedUid ||
              (typeof regData.email === 'string' &&
                a.email &&
                a.email.toLowerCase() === regData.email.toLowerCase())
          );

          const activatedUser: UserSession = {
            uid: approvedUid,
            name: typeof regData.name === 'string' ? regData.name : 'Guru Baru',
            email: typeof regData.email === 'string' ? regData.email : '',
            role,
            assignedClass,
            ...(subject ? { subject, assignedGradeLevel } : {}),
            status: 'active',
            sessionVersion:
              matchedByUidOrEmailIdx >= 0
                ? (currentAccounts[matchedByUidOrEmailIdx].sessionVersion ?? 1) + 1
                : 1
          };

          const updatedAccounts = [...currentAccounts];
          if (matchedByUidOrEmailIdx >= 0) {
            updatedAccounts[matchedByUidOrEmailIdx] = {
              ...updatedAccounts[matchedByUidOrEmailIdx],
              ...activatedUser
            };
          } else {
            updatedAccounts.push(activatedUser);
          }
          await saveAccountsDAL(updatedAccounts);
        } else if (existingAccountIdx >= 0) {
          const targetAccount = currentAccounts[existingAccountIdx];
          if (
            auth.session?.role === 'operator' &&
            (targetAccount.role === 'superuser' ||
              targetAccount.role === 'kepala_sekolah' ||
              targetAccount.role === 'operator')
          ) {
            return apiError('Akses ditolak: Operator tidak berwenang mengaktifkan akun Superuser, Kepala Sekolah, atau sesama Operator.', undefined, 403);
          }
          const targetStatus = targetAccount.status;
          if (targetStatus !== 'pending_approval' && auth.session?.role !== 'superuser') {
            return apiError('Akses ditolak: Hanya Superuser yang berwenang mengaktifkan kembali akun yang tidak berstatus pending_approval.', undefined, 403);
          }

          const assignedGradeLevel = parsed.data.assignedGradeLevel;
          if (targetAccount.role === 'guru_mapel' && !assignedGradeLevel) {
            return apiError(
              'Jenjang tugas (assignedGradeLevel) wajib diisi untuk persetujuan guru mapel.',
              undefined,
              400
            );
          }

          const updatedAccounts = [...currentAccounts];
          approvedUid = updatedAccounts[existingAccountIdx].uid;
          updatedAccounts[existingAccountIdx] = {
            ...updatedAccounts[existingAccountIdx],
            ...(targetAccount.role === 'guru_mapel' && assignedGradeLevel
              ? { assignedGradeLevel }
              : {}),
            status: 'active',
            sessionVersion: (updatedAccounts[existingAccountIdx].sessionVersion ?? 1) + 1
          };
          await saveAccountsDAL(updatedAccounts);
        }

        invalidateAccountsCache();
        _clearAccountsCacheForTesting();

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Admin',
          actorRole: auth.session?.role || 'superuser',
          action: 'ADMIN_SYNC_IDENTITY',
          workspaceId: 'ws_admin',
          targetEntity: 'registration',
          targetId: regId,
          status: 'success',
          details: { action: 'approve_registration', regId, approvedUid }
        });

        return apiSuccess({ regId, uid: approvedUid, status: 'approved' });
      }

      if (action === 'reset_accounts') {
        if (auth.session?.role !== 'superuser') {
          return apiError('Akses ditolak: Hanya Superuser yang berwenang mereset seluruh akun ke konfigurasi default.', undefined, 403);
        }
        await saveAccountsDAL(PRESET_ACCOUNTS);
        invalidateAccountsCache();
        _clearAccountsCacheForTesting();

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Superuser',
          actorRole: 'superuser',
          action: 'ADMIN_SYNC_IDENTITY',
          workspaceId: 'ws_admin',
          status: 'success',
          details: { action: 'reset_accounts', count: PRESET_ACCOUNTS.length }
        });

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
