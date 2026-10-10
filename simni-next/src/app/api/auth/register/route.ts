import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const RegisterSchema = z.object({
  verificationToken: z.string().min(10, 'Token verifikasi email wajib disertakan'),
  name: z.string().min(2, 'Nama lengkap minimal 2 karakter').max(100),
  email: z.string().email('Format email tidak valid'),
  slot: z.string().min(1, 'Penugasan kelas/mapel wajib dipilih'),
  inviteCode: z.string().min(4, 'Kode undangan wajib diisi'),
  password: z.string().min(10, 'Kata sandi minimal 10 karakter')
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = RegisterSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        'Data pendaftaran tidak valid: ' + parsed.error.issues.map((i) => i.message).join(', '),
        undefined,
        400
      );
    }

    const { verificationToken, name, email, slot, inviteCode } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const { adminDatabase } = getFirebaseAdmin();

    // 1. Verify single-use OTP verification proof token
    const tokenPath = `administrativeOperations/verifiedOtpTokens/${verificationToken}`;
    const tokenRef = adminDatabase.ref(tokenPath);
    const tokenSnap = await tokenRef.get();

    if (!tokenSnap.exists()) {
      return apiError(
        'Bukti verifikasi email tidak valid atau telah kedaluwarsa. Silakan verifikasi OTP kembali.',
        undefined,
        400
      );
    }

    const tokenData = tokenSnap.val();
    if (Date.now() > (tokenData.expiresAt || 0) || tokenData.email !== normalizedEmail) {
      await tokenRef.remove();
      return apiError(
        'Bukti verifikasi email telah kedaluwarsa atau email tidak cocok. Silakan minta kode OTP baru.',
        undefined,
        400
      );
    }

    // 2. Validate invite code against server administrativeOperations/invites/{codeHash}
    const cleanInvite = inviteCode.trim().toUpperCase();
    const codeHash = createHash('sha256').update(cleanInvite).digest('hex');
    const invitePath = `administrativeOperations/invites/${codeHash}`;
    const inviteRef = adminDatabase.ref(invitePath);
    const inviteSnap = await inviteRef.get();

    if (!inviteSnap.exists()) {
      return apiError(
        'Kode undangan tidak valid atau tidak terdaftar di sistem SIMNI.',
        undefined,
        400
      );
    }

    const inviteData = inviteSnap.val();
    if (inviteData.isUsed) {
      return apiError(
        'Kode undangan ini telah digunakan sebelumnya. Hubungi Superuser untuk mendapatkan kode baru.',
        undefined,
        400
      );
    }

    if (inviteData.expiresAt && Date.now() > inviteData.expiresAt) {
      return apiError(
        'Kode undangan telah kedaluwarsa. Hubungi Superuser untuk meminta kode baru.',
        undefined,
        400
      );
    }

    // 3. Mark invite code as consumed and delete verification token
    await inviteRef.update({
      isUsed: true,
      usedBy: normalizedEmail,
      usedAt: Date.now()
    });
    await tokenRef.remove();

    // 4. Save pending registration record for Superuser review (Does not create Firebase Auth account automatically)
    const regId = `REG_${Date.now()}_${randomBytes(4).toString('hex')}`;
    const registrationPath = `administrativeOperations/pendingRegistrations/${regId}`;

    await adminDatabase.ref(registrationPath).set({
      id: regId,
      name: name.trim(),
      email: normalizedEmail,
      slot: slot.trim(),
      inviteCode: cleanInvite,
      status: 'pending_approval',
      requestedAt: new Date().toISOString()
    });

    return apiSuccess({
      registrationId: regId,
      message: 'Permohonan akun guru berhasil diajukan dan sedang menunggu persetujuan Superuser.'
    });
  } catch (err: unknown) {
    return apiError('Gagal memproses pendaftaran guru.', err, 500);
  }
}
