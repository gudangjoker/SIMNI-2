import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { rateLimit } from '@/lib/security/rate-limit';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const VERIFICATION_TOKEN_REGEX = /^vtok_[a-f0-9]{48}$/;

const RegisterSchema = z.object({
  verificationToken: z
    .string()
    .regex(VERIFICATION_TOKEN_REGEX, 'Format token verifikasi email tidak valid'),
  name: z.string().min(2, 'Nama lengkap minimal 2 karakter').max(100),
  email: z.string().email('Format email tidak valid'),
  slot: z.string().min(1, 'Penugasan kelas/mapel wajib dipilih').max(64),
  inviteCode: z.string().min(4, 'Kode undangan wajib diisi').max(64),
  password: z.string().min(10, 'Kata sandi minimal 10 karakter').max(128)
});

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get('x-real-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ||
    'unknown'
  );
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const limitCheck = await rateLimit(`register_ip_${ip}`, 10, 3600);
    if (!limitCheck.allowed) {
      return apiError(
        `Terlalu banyak percobaan pendaftaran. Silakan coba lagi dalam ${limitCheck.retryAfterSec} detik.`,
        undefined,
        429
      );
    }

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

    // 1. Verify single-use OTP verification proof token (strictly validated format prevents path traversal)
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

    // 2. Atomically validate & consume invite code via RTDB transaction (prevents TOCTOU race condition)
    const cleanInvite = inviteCode.trim().toUpperCase();
    const codeHash = createHash('sha256').update(cleanInvite).digest('hex');
    const invitePath = `administrativeOperations/invites/${codeHash}`;
    const inviteRef = adminDatabase.ref(invitePath);

    type InviteOutcome = 'not_found' | 'used' | 'expired' | 'ok';
    let inviteOutcome: InviteOutcome = 'not_found';

    const txResult = await inviteRef.transaction((current) => {
      inviteOutcome = 'not_found';
      if (current === null || current === undefined) {
        return current;
      }
      if (current.isUsed) {
        inviteOutcome = 'used';
        return; // Abort
      }
      if (current.expiresAt && Date.now() > current.expiresAt) {
        inviteOutcome = 'expired';
        return; // Abort
      }
      inviteOutcome = 'ok';
      return {
        ...current,
        isUsed: true,
        usedBy: normalizedEmail,
        usedAt: Date.now()
      };
    });

    if (inviteOutcome === 'not_found') {
      return apiError(
        'Kode undangan tidak valid atau tidak terdaftar di sistem SIMNI.',
        undefined,
        400
      );
    }
    if (inviteOutcome === 'used') {
      return apiError(
        'Kode undangan ini telah digunakan sebelumnya. Hubungi Superuser untuk mendapatkan kode baru.',
        undefined,
        400
      );
    }
    if (inviteOutcome === 'expired') {
      return apiError(
        'Kode undangan telah kedaluwarsa. Hubungi Superuser untuk meminta kode baru.',
        undefined,
        400
      );
    }
    if (!txResult.committed) {
      return apiError('Gagal memproses kode undangan. Silakan coba kembali.', undefined, 503);
    }

    // 3. Delete single-use verification token after invite is atomically consumed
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
