import { NextRequest, NextResponse } from 'next/server';
import { randomInt, randomBytes, createHmac, createHash, timingSafeEqual } from 'crypto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/security/rate-limit';
import { sendEmail } from '@/lib/email/send-email';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { bumpUserSessionVersionDAL } from '@/lib/dal/accounts-dal';
import { invalidateAccountsCache } from '@/lib/auth/server-session';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';

export const dynamic = 'force-dynamic';

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'test') {
      return 'test_secret_must_be_at_least_32_characters_long_for_security';
    }
    throw new Error('SESSION_SECRET environment variable is missing or insecure (< 32 chars).');
  }
  return secret;
}

function hashCode(code: string): string {
  const secret = getSessionSecret();
  return createHmac('sha256', secret).update(code.trim()).digest('hex');
}

function getOtpRecordPath(email: string, purpose: string): string {
  const hash = createHash('sha256').update(`${email.trim().toLowerCase()}_${purpose}`).digest('hex');
  return `administrativeOperations/otp/${hash}`;
}

export async function POST(req: NextRequest) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  try {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      'unknown';
    const body = await req.json();
    const { action, purpose, email, otp, newPassword } = body;

    const normalizedEmail = (email || '').trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      return NextResponse.json(
        { success: false, error: 'Alamat email tidak valid.' },
        { status: 400 }
      );
    }

    const validPurpose = purpose === 'reset-password' ? 'reset-password' : 'register';
    const { adminDatabase, adminAuth } = getFirebaseAdmin();
    const otpPath = getOtpRecordPath(normalizedEmail, validPurpose);
    const otpRef = adminDatabase.ref(otpPath);

    // =========================================================================
    // 1. ACTION: SEND OTP
    // =========================================================================
    if (action === 'send') {
      // Rate Limit: 10 per hour per IP
      const ipLimit = await rateLimit(`otp_send_ip_${ip}`, 10, 3600);
      if (!ipLimit.allowed) {
        return NextResponse.json(
          { success: false, error: `Batas pengiriman OTP per IP tercapai. Silakan coba lagi dalam ${ipLimit.retryAfterSec} detik.` },
          { status: 429 }
        );
      }

      // Rate Limit: 3 per 15 minutes per Email
      const emailLimit = await rateLimit(`otp_send_email_${normalizedEmail}`, 3, 900);
      if (!emailLimit.allowed) {
        return NextResponse.json(
          { success: false, error: `Batas pengiriman OTP untuk email ini tercapai (maks 3 kali per 15 menit). Silakan coba lagi dalam ${emailLimit.retryAfterSec} detik.` },
          { status: 429 }
        );
      }

      // Cooldown: 60 seconds check
      const currentSnap = await otpRef.get();
      const currentData = currentSnap.val();
      const now = Date.now();
      if (currentData && now - (currentData.createdAt || 0) < 60_000) {
        const remainingCooldown = Math.ceil((60_000 - (now - currentData.createdAt)) / 1000);
        return NextResponse.json(
          { success: false, error: `Mohon tunggu ${remainingCooldown} detik sebelum meminta kode OTP kembali.` },
          { status: 429 }
        );
      }

      // Purpose handling
      let shouldSendEmail = true;
      if (validPurpose === 'reset-password') {
        try {
          await adminAuth.getUserByEmail(normalizedEmail);
        } catch {
          // Do not leak whether the account exists
          shouldSendEmail = false;
        }
      }

      if (shouldSendEmail) {
        // Generate 6-digit cryptographically secure random integer
        const generatedOtp = randomInt(100000, 1000000).toString();
        const codeHash = hashCode(generatedOtp);
        const expiresAt = now + 10 * 60 * 1000; // 10 minutes

        await otpRef.set({
          codeHash,
          expiresAt,
          attempts: 0,
          purpose: validPurpose,
          createdAt: now
        });

        // Dispatch Email
        const emailSubject = validPurpose === 'reset-password'
          ? 'Kode Pemulihan Kata Sandi SIMNI'
          : 'Kode Verifikasi Pendaftaran Akun SIMNI';

        const emailText = `Halo,\n\nKode verifikasi keamanan SIMNI Anda adalah:\n\n${generatedOtp}\n\nKode ini berlaku selama 10 menit. Jangan berikan kode ini kepada siapa pun demi keamanan akun Anda.\n\nSalam,\nTim SIMNI`;

        const mailResult = await sendEmail({
          to: normalizedEmail,
          subject: emailSubject,
          text: emailText
        });

        if (!mailResult.success) {
          // Fail closed in production: if email cannot be sent, remove stored OTP and return 503
          await otpRef.remove();
          return NextResponse.json(
            { success: false, error: mailResult.error || 'Gagal mengirimkan email verifikasi. Penyimpanan sementara tidak tersedia.' },
            { status: 503 }
          );
        }
      } else {
        // Persist cooldown marker even when account does not exist to prevent timing/cooldown enumeration
        await otpRef.set({
          notFound: true,
          expiresAt: now + 60_000,
          attempts: 0,
          purpose: validPurpose,
          createdAt: now
        });
      }

      // For reset-password, always reply with generic message
      const responseMessage = validPurpose === 'reset-password'
        ? 'Jika email Anda terdaftar di sistem, kode verifikasi 6-digit telah dikirimkan.'
        : `Kode verifikasi OTP 6-digit berhasil dikirimkan ke email Anda.`;

      return NextResponse.json({
        success: true,
        message: responseMessage,
        expiresInSeconds: 600
      });
    }

    // =========================================================================
    // 2. ACTION: VERIFY OTP
    // =========================================================================
    if (action === 'verify') {
      if (validPurpose === 'reset-password') {
        if (typeof newPassword !== 'string' || newPassword.length < 10 || newPassword.length > 128) {
          return NextResponse.json({ success:false, error:'Kata sandi baru wajib 10-128 karakter.' }, { status: 400 });
        }
      }

      // Rate Limit: 10 per 15 minutes per IP & per Email
      const verifyLimit = await rateLimit(`otp_verify_ip_${ip}`, 10, 900);
      if (!verifyLimit.allowed) {
        return NextResponse.json(
          { success: false, error: `Batas percobaan verifikasi per IP tercapai. Silakan coba lagi dalam ${verifyLimit.retryAfterSec} detik.` },
          { status: 429 }
        );
      }

      const verifyEmailLimit = await rateLimit(`otp_verify_email_${normalizedEmail}`, 10, 900);
      if (!verifyEmailLimit.allowed) {
        return NextResponse.json(
          { success: false, error: `Batas percobaan verifikasi untuk email ini tercapai. Silakan coba lagi dalam ${verifyEmailLimit.retryAfterSec} detik.` },
          { status: 429 }
        );
      }

      if (!otp || typeof otp !== 'string') {
        return NextResponse.json(
          { success: false, error: 'Kode OTP wajib diisi.' },
          { status: 400 }
        );
      }

      const inputHash = hashCode(otp);
      const inputHashBuf = Buffer.from(inputHash, 'hex');

      type OtpOutcome = 'not_found' | 'expired' | 'exceeded' | 'wrong' | 'ok';
      const initialOutcome = (): OtpOutcome => 'not_found';
      let outcome: OtpOutcome = initialOutcome();
      let remainingAttempts = 0;

      // Atomic transaction on OTP record
      const txResult = await otpRef.transaction((current) => {
        // RESET status pada SETIAP pemanggilan callback (callback bisa dipanggil berulang kali)
        outcome = 'not_found';
        remainingAttempts = 0;

        if (current === null || current === undefined) {
          // PENTING: kembalikan current (null) agar Firebase memuat nilai sebenarnya lalu memanggil ulang.
          // JANGAN return undefined di sini.
          return current;
        }

        if (current.notFound) {
          outcome = 'not_found';
          return current;
        }

        const now = Date.now();
        if (now > (current.expiresAt || 0)) {
          outcome = 'expired';
          return null; // hapus record kedaluwarsa
        }

        const storedHashBuf = Buffer.from(current.codeHash || '', 'hex');
        const matches =
          storedHashBuf.length === inputHashBuf.length && timingSafeEqual(storedHashBuf, inputHashBuf);

        if (matches) {
          outcome = 'ok';
          return null; // konsumsi OTP secara atomik
        }

        const nextAttempts = (current.attempts || 0) + 1;
        if (nextAttempts >= 5) {
          outcome = 'exceeded';
          return null;
        }

        outcome = 'wrong';
        remainingAttempts = Math.max(0, 5 - nextAttempts);
        return { ...current, attempts: nextAttempts };
      });

      if (!txResult.committed && outcome !== 'not_found') {
        return NextResponse.json(
          { success: false, error: 'Penyimpanan sementara tidak tersedia.' },
          { status: 503 }
        );
      }

      if (outcome === 'not_found') {
        return NextResponse.json(
          { success: false, error: 'Kode OTP tidak ditemukan atau telah digunakan. Silakan minta kode baru.' },
          { status: 400 }
        );
      }

      if (outcome === 'expired') {
        return NextResponse.json(
          { success: false, error: 'Kode OTP telah kedaluwarsa. Silakan minta kode baru.' },
          { status: 400 }
        );
      }

      if (outcome === 'exceeded') {
        return NextResponse.json(
          { success: false, error: 'Batas percobaan salah terlampaui (maks 5 kali). Record OTP telah dihapus demi keamanan.' },
          { status: 429 }
        );
      }

      if (outcome === 'wrong') {
        return NextResponse.json(
          { success: false, error: `Kode OTP salah. Sisa kesempatan: ${remainingAttempts} kali.` },
          { status: 400 }
        );
      }

      // Verification succeeded!
      if (validPurpose === 'reset-password') {
        try {
          const userRecord = await adminAuth.getUserByEmail(normalizedEmail);
          await adminAuth.updateUser(userRecord.uid, { password: newPassword });

          // Revoke Firebase refresh tokens & bump server sessionVersion so existing sessions are invalidated immediately
          if (typeof adminAuth.revokeRefreshTokens === 'function') {
            await adminAuth.revokeRefreshTokens(userRecord.uid);
          }
          try {
            await bumpUserSessionVersionDAL({ uid: userRecord.uid, email: normalizedEmail });
            invalidateAccountsCache();
          } catch (svErr) {
            console.warn('[OTP Reset Password] Gagal menaikkan sessionVersion:', svErr);
          }

          const requestId = getOrGenerateCorrelationId(req);
          await logAuditEvent({
            requestId,
            actorUid: userRecord.uid,
            actorName: userRecord.displayName || normalizedEmail,
            actorRole: (userRecord.customClaims?.role as 'superuser' | 'guru_kelas' | 'guru_mapel') || 'system',
            action: 'AUTH_PASSWORD_RESET',
            workspaceId: 'ws_admin',
            targetEntity: 'user',
            targetId: userRecord.uid,
            status: 'success',
            details: { email: normalizedEmail }
          });
        } catch (authErr: unknown) {
          const authMsg = authErr instanceof Error ? authErr.message : 'Akun tidak ditemukan atau gagal diperbarui.';
          return NextResponse.json(
            { success: false, error: `Gagal memperbarui kata sandi: ${authMsg}` },
            { status: 400 }
          );
        }

        return NextResponse.json({
          success: true,
          verified: true,
          message: 'Kata sandi akun Anda berhasil diperbarui. Silakan masuk menggunakan kata sandi baru.'
        });
      }

      if (validPurpose === 'register') {
        // Issue single-use 15-minute verification token for teacher registration
        const verificationToken = `vtok_${randomBytes(24).toString('hex')}`;
        const tokenPath = `administrativeOperations/verifiedOtpTokens/${verificationToken}`;
        await adminDatabase.ref(tokenPath).set({
          email: normalizedEmail,
          expiresAt: Date.now() + 15 * 60 * 1000,
          createdAt: Date.now()
        });

        return NextResponse.json({
          success: true,
          verified: true,
          verificationToken,
          message: 'Verifikasi identitas email berhasil.'
        });
      }
    }

    return NextResponse.json(
      { success: false, error: 'Aksi OTP tidak dikenali.' },
      { status: 400 }
    );
  } catch (err: unknown) {
    console.error('[OTP API] Internal error:', err);
    return NextResponse.json({ success: false, error: 'Terjadi kegagalan pada layanan OTP.' }, { status: 500 });
  }
}
