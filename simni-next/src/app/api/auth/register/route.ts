import { NextRequest } from 'next/server';
import { createHash, randomBytes } from 'crypto';
import type { Auth } from 'firebase-admin/auth';
import type { Database } from 'firebase-admin/database';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { rateLimit } from '@/lib/security/rate-limit';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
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
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'unknown'
  );
}

/**
 * Mengembalikan undangan menjadi belum terpakai. Kegagalan di sini tidak boleh
 * menutupi error utama, sehingga ditelan setelah dicatat.
 */
async function releaseInvite(inviteRef: ReturnType<Database['ref']>): Promise<void> {
  try {
    await inviteRef.transaction((current) => {
      if (current === null || current === undefined) return current;
      const next: Record<string, unknown> = { ...(current as Record<string, unknown>), isUsed: false };
      delete next.usedBy;
      delete next.usedAt;
      return next;
    });
  } catch (err: unknown) {
    console.warn('[Register API] Gagal mengembalikan status undangan:', err);
  }
}

async function emailExistsInAccounts(
  adminDatabase: Database,
  normalizedEmail: string
): Promise<boolean> {
  const snap = await adminDatabase.ref('administrativeOperations/accounts/users').get();
  if (!snap.exists()) return false;
  const raw = snap.val();
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
    ? Object.values(raw as Record<string, unknown>)
    : [];
  return list.some((acc) => {
    const email = (acc as { email?: unknown } | null)?.email;
    return typeof email === 'string' && email.trim().toLowerCase() === normalizedEmail;
  });
}

async function assertEmailAvailable(
  adminAuth: Auth,
  adminDatabase: Database,
  normalizedEmail: string
): Promise<ReturnType<typeof apiError> | null> {
  try {
    await adminAuth.getUserByEmail(normalizedEmail);
    return apiError(
      'Email ini sudah terdaftar pada sistem autentikasi. Gunakan email lain atau hubungi Superuser.',
      undefined,
      409
    );
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code !== 'auth/user-not-found') {
      return apiError(
        'Layanan autentikasi sedang tidak tersedia. Pendaftaran belum diproses, silakan coba kembali.',
        err,
        503
      );
    }
  }

  try {
    if (await emailExistsInAccounts(adminDatabase, normalizedEmail)) {
      return apiError(
        'Email ini sudah terdaftar sebagai akun sekolah. Gunakan email lain atau hubungi Superuser.',
        undefined,
        409
      );
    }
  } catch (err: unknown) {
    return apiError(
      'Gagal memeriksa data akun sekolah. Pendaftaran belum diproses, silakan coba kembali.',
      err,
      503
    );
  }

  return null;
}

export async function POST(req: NextRequest) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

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

    const { verificationToken, name, email, slot, inviteCode, password } = parsed.data;
    const normalizedEmail = email.trim().toLowerCase();
    const { adminDatabase, adminAuth } = getFirebaseAdmin();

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
    if (
      Date.now() > (tokenData.expiresAt || 0) ||
      tokenData.email !== normalizedEmail ||
      (tokenData.failedAttempts || 0) >= 5
    ) {
      await tokenRef.remove();
      return apiError(
        'Bukti verifikasi email telah kedaluwarsa atau email tidak cocok. Silakan minta kode OTP baru.',
        undefined,
        400
      );
    }

    // Check if teacher registration is globally open before consuming the invite code
    try {
      const regOpenRef = adminDatabase.ref('administrativeOperations/settings/registrationOpen');
      if (regOpenRef && typeof regOpenRef.get === 'function') {
        const regOpenSnap = await regOpenRef.get();
        if (regOpenSnap?.exists?.() && regOpenSnap.val() === false) {
          return apiError('Pendaftaran akun guru sedang ditutup oleh Administrator.', undefined, 403);
        }
      }
    } catch {
      // Fallback open if settings path is not seeded or mocked
    }

    // 2. Tolak lebih awal bila email sudah terdaftar (Firebase Auth atau accounts/users) sebelum undangan dikonsumsi
    const emailConflict = await assertEmailAvailable(adminAuth, adminDatabase, normalizedEmail);
    if (emailConflict) return emailConflict;

    // 3. Atomically validate & consume invite code via RTDB transaction (prevents TOCTOU race condition)
    const cleanInvite = inviteCode.trim().toUpperCase();
    const codeHash = createHash('sha256').update(cleanInvite).digest('hex');
    const invitePath = `administrativeOperations/invites/${codeHash}`;
    const inviteRef = adminDatabase.ref(invitePath);

    type InviteOutcome = 'not_found' | 'used' | 'expired' | 'slot_mismatch' | 'ok';
    let inviteOutcome = 'not_found' as InviteOutcome;
    let boundSlot = slot.trim();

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
      if (current.slot && current.slot.trim() !== slot.trim()) {
        inviteOutcome = 'slot_mismatch';
        return; // Abort
      }
      boundSlot = (current.slot || slot).trim();
      inviteOutcome = 'ok';
      return {
        ...current,
        isUsed: true,
        usedBy: normalizedEmail,
        usedAt: Date.now()
      };
    });

    if (inviteOutcome !== 'ok') {
      const nextFailedAttempts = (tokenData.failedAttempts || 0) + 1;
      if (nextFailedAttempts >= 5) {
        await tokenRef.remove();
      } else {
        await tokenRef.set({
          ...tokenData,
          failedAttempts: nextFailedAttempts
        });
      }
    }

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
    if (inviteOutcome === 'slot_mismatch') {
      return apiError(
        'Kode undangan ini tidak berlaku untuk penugasan kelas/mapel yang dipilih.',
        undefined,
        400
      );
    }
    if (!txResult.committed) {
      return apiError('Gagal memproses kode undangan. Silakan coba kembali.', undefined, 503);
    }

    // 4. Delete single-use verification token after invite is atomically consumed
    await tokenRef.remove();

    // 5. Buat akun Firebase Auth (tanpa UID palsu)
    let newUid: string;
    try {
      const createdUser = await adminAuth.createUser({
        email: normalizedEmail,
        password,
        displayName: name.trim(),
        emailVerified: true
      });
      if (!createdUser?.uid) {
        throw new Error('Firebase Auth tidak mengembalikan UID pengguna.');
      }
      newUid = createdUser.uid;
    } catch (err: unknown) {
      await releaseInvite(inviteRef);
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/email-already-exists') {
        return apiError(
          'Email ini sudah terdaftar pada sistem autentikasi. Gunakan email lain atau hubungi Superuser.',
          undefined,
          409
        );
      }
      return apiError(
        'Gagal membuat akun autentikasi guru. Undangan dikembalikan dan belum terpakai, silakan coba kembali.',
        err,
        503
      );
    }

    // 6. Simpan permohonan dan akun pending dalam satu langkah; batalkan semuanya bila gagal
    const regId = `REG_${Date.now()}_${randomBytes(4).toString('hex')}`;
    const registrationPath = `administrativeOperations/pendingRegistrations/${regId}`;

    const specialistSubjects = new Set([
      'PJOK',
      'PAI',
      'Komputer',
      'Bahasa Inggris',
      'Bahasa Arab',
      'BTQ',
      'Tahfidz',
      'Bahasa Sunda',
      'Seni Musik',
      'Seni Rupa'
    ]);
    const derivedRole =
      boundSlot === 'Kepala Sekolah'
        ? 'kepala_sekolah'
        : boundSlot === 'Operator'
        ? 'operator'
        : specialistSubjects.has(boundSlot)
        ? 'guru_mapel'
        : 'guru_kelas';
    const derivedClass =
      boundSlot === 'Kepala Sekolah' || boundSlot === 'Operator'
        ? '1A'
        : specialistSubjects.has(boundSlot)
        ? boundSlot === 'PJOK' || boundSlot === 'PAI'
          ? boundSlot
          : '1A'
        : boundSlot;
    const derivedSubject = specialistSubjects.has(boundSlot) ? boundSlot : undefined;

    const newAccount = {
      uid: newUid,
      name: name.trim(),
      email: normalizedEmail,
      role: derivedRole,
      assignedClass: derivedClass,
      ...(derivedSubject ? { subject: derivedSubject } : {}),
      status: 'pending_approval' as const,
      sessionVersion: 1,
      registrationId: regId,
      createdAt: new Date().toISOString()
    };

    try {
      await adminDatabase.ref(registrationPath).set({
        id: regId,
        uid: newUid,
        name: name.trim(),
        email: normalizedEmail,
        slot: boundSlot,
        status: 'pending_approval',
        requestedAt: new Date().toISOString()
      });

      const usersRef = adminDatabase.ref('administrativeOperations/accounts/users');
      const usersTx = await usersRef.transaction((current) => {
        const list: Record<string, unknown>[] = Array.isArray(current)
          ? (current as Record<string, unknown>[])
          : current && typeof current === 'object'
          ? Object.values(current as Record<string, Record<string, unknown>>)
          : [];
        const base = list.length > 0 ? list : (PRESET_ACCOUNTS as unknown as Record<string, unknown>[]);
        return [...base.filter((acc) => acc?.uid !== newUid), newAccount];
      });
      if (!usersTx.committed) {
        throw new Error('Transaksi penyimpanan akun dibatalkan.');
      }
    } catch (err: unknown) {
      try {
        await adminDatabase.ref(registrationPath).remove();
      } catch (cleanupErr: unknown) {
        console.warn('[Register API] Gagal menghapus permohonan yang gagal disimpan:', cleanupErr);
      }
      try {
        await adminAuth.deleteUser(newUid);
      } catch (cleanupErr: unknown) {
        console.warn('[Register API] Gagal menghapus user Auth hasil pendaftaran:', cleanupErr);
      }
      await releaseInvite(inviteRef);
      return apiError(
        'Gagal menyimpan data pendaftaran guru. Undangan dikembalikan dan belum terpakai, silakan coba kembali.',
        err,
        503
      );
    }

    return apiSuccess({
      registrationId: regId,
      uid: newUid,
      message: 'Permohonan akun guru berhasil diajukan dan sedang menunggu persetujuan Superuser.'
    });
  } catch (err: unknown) {
    return apiError('Gagal memproses pendaftaran guru.', err, 500);
  }
}
