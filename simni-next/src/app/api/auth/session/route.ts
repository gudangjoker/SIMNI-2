import { NextRequest, NextResponse } from 'next/server';
import { createSignedSessionToken, verifySignedSessionToken } from '@/lib/auth/session-token';
import { requireAuth, validateCsrfOrigin, invalidateAccountsCache } from '@/lib/auth/server-session';
import { getAccountsDAL, bumpUserSessionVersionDAL } from '@/lib/dal/accounts-dal';
import { workspaceIdForClass, workspaceIdForSpecialist } from '@/lib/auth/workspace-registry';
import { toSafeUserDTO } from '@/lib/security/dto';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { env } from '@/lib/env';
import { UserSession } from '@/types/auth';
import { z } from 'zod';
import { rateLimit } from '@/lib/security/rate-limit';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';

export const dynamic = 'force-dynamic';

const CreateSessionSchema = z
  .object({
    idToken: z.string().min(1, 'Firebase ID token wajib disertakan.')
  })
  .strict();

interface VerifiedTokenIdentity {
  uid: string;
  email?: string;
  email_verified?: boolean;
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedTokenIdentity> {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.NODE_ENV === 'test') {
    const { adminAuth } = getFirebaseAdmin();
    return await adminAuth.verifyIdToken(idToken, true);
  }

  const verifyRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.NEXT_PUBLIC_FIREBASE_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      cache: 'no-store'
    }
  );

  if (!verifyRes.ok) {
    throw new Error('Token autentikasi ditolak oleh Firebase Identity Toolkit.');
  }

  const verifyData = (await verifyRes.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      disabled?: boolean;
    }>;
  };

  const account = verifyData.users?.[0];
  if (!account?.localId || account.disabled) {
    throw new Error('Identitas pengguna tidak ditemukan atau telah dinonaktifkan.');
  }

  return {
    uid: account.localId,
    email: account.email,
    email_verified: Boolean(account.emailVerified)
  };
}

/**
 * Server-Side Session API (Master Plan P0 - Section 3.1 & 3.2)
 * Client CANNOT create session cookies or supply raw uids/roles.
 * Server cryptographically verifies Firebase ID token, queries authoritative DAL,
 * syncs custom claims to Firebase Auth, and issues an HttpOnly signed cookie.
 */
export async function POST(req: NextRequest) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  try {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      'unknown';
    const limitCheck = await rateLimit(`session_auth_${ip}`, 10, 60);
    if (!limitCheck.allowed) {
      return apiError(`Terlalu banyak percobaan autentikasi. Silakan tunggu ${limitCheck.retryAfterSec} detik.`, undefined, 429);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return apiError('Permintaan tidak memiliki payload JSON yang valid.', undefined, 400);
    }

    const parsed = CreateSessionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Payload sesi tidak valid: idToken wajib disertakan dan tidak boleh menyertakan field tambahan.', undefined, 400);
    }

    const { idToken } = parsed.data;

    // Cryptographically verify Firebase ID token
    let decodedToken: VerifiedTokenIdentity;
    try {
      decodedToken = await verifyFirebaseIdToken(idToken);
    } catch (err: unknown) {
      return apiError('Token autentikasi tidak valid atau telah dicabut.', err instanceof Error ? err.message : undefined, 401);
    }

    const { uid, email } = decodedToken;
    if (!uid) {
      return apiError('Token autentikasi tidak memiliki identitas pengguna yang sah.', undefined, 401);
    }

    const requireVerified = process.env.REQUIRE_EMAIL_VERIFIED === 'true';
    if (requireVerified && decodedToken.email_verified !== true) {
      return apiError('Email akun belum terverifikasi.', undefined, 401);
    }

    // Lookup authoritative user account from DAL (Source of Truth - Fail Closed)
    let accounts: UserSession[];
    try {
      accounts = await getAccountsDAL();
    } catch (err: unknown) {
      return apiError('Layanan direktori akun sementara tidak tersedia.', err instanceof Error ? err.message : undefined, 503);
    }

    let matchedUser = accounts.find((a) => a.uid === uid);
    if (!matchedUser && email) {
      const emailMatchedUser = accounts.find(
        (a) => Boolean(a.email) && a.email.toLowerCase() === email.toLowerCase()
      );
      if (emailMatchedUser) {
        if (decodedToken.email_verified === false) {
          return apiError('Email belum diverifikasi.', undefined, 403);
        }
        matchedUser = emailMatchedUser;
      }
    }

    if (!matchedUser) {
      return apiError('Akun pengguna tidak terdaftar dalam direktori sekolah yang sah.', undefined, 401);
    }

    // Check account status if profile object defines status
    if ('status' in matchedUser && (matchedUser as unknown as { status?: string }).status !== 'active') {
      return apiError('Akun dinonaktifkan atau belum disetujui.', undefined, 401);
    }

    const wsId =
      matchedUser.role === 'guru_mapel' && matchedUser.subject
        ? workspaceIdForSpecialist(matchedUser.subject, matchedUser.assignedGradeLevel)
        : matchedUser.role === 'operator'
        ? 'ws_admin'
        : workspaceIdForClass(matchedUser.assignedClass);

    // Sync custom claims to Firebase Auth for downstream rules verification
    // Always target the cryptographically verified Firebase Auth UID (uid from decodedToken)
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.NODE_ENV === 'test') {
      try {
        const { adminAuth } = getFirebaseAdmin();
        await adminAuth.setCustomUserClaims(uid, {
          role: matchedUser.role,
          workspaceId: wsId,
          assignedClass: matchedUser.assignedClass,
          subject: matchedUser.subject || null,
          gradeLevel: matchedUser.assignedGradeLevel || null
        });
      } catch (claimErr) {
        return apiError('Gagal menyinkronkan hak akses akun.', claimErr, 503);
      }
    }

    const effectiveUser: UserSession = {
      ...matchedUser,
      uid
    };

    // Sign session token (8 hours = 28800s, using authoritative sessionVersion from DAL)
    const sessionVersion = matchedUser.sessionVersion ?? 1;
    const signedToken = await createSignedSessionToken(effectiveUser, wsId, 28800, sessionVersion);
    const safeUser = toSafeUserDTO(effectiveUser);

    const requestId = getOrGenerateCorrelationId(req);
    await logAuditEvent({
      requestId,
      actorUid: matchedUser.uid,
      actorName: matchedUser.name || 'Unknown',
      actorRole: matchedUser.role,
      action: 'AUTH_LOGIN',
      workspaceId: wsId,
      status: 'success',
      details: { email: matchedUser.email, role: matchedUser.role }
    });

    const response = NextResponse.json({
      success: true,
      data: safeUser
    });

    // Set HttpOnly, Secure, SameSite=Lax cookie from server only (8 hours expiry)
    response.cookies.set('simni_session', signedToken, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 28800
    });

    return response;
  } catch (err: unknown) {
    return apiError('Gagal memproses sesi autentikasi server.', err instanceof Error ? err.message : undefined, 500);
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (auth.error || !auth.session) {
      return apiError(auth.error || 'Sesi tidak sah atau telah kedaluwarsa.', undefined, auth.status || 401);
    }

    return apiSuccess(toSafeUserDTO(auth.session));
  } catch (err: unknown) {
    return apiError('Gagal memverifikasi sesi.', err instanceof Error ? err.message : undefined, 500);
  }
}

export async function DELETE(req: NextRequest) {
  if (!validateCsrfOrigin(req)) {
    return apiError('Pelanggaran keamanan CSRF: Permintaan penutupan sesi dari origin tidak sah.', undefined, 403);
  }

  const sessionCookie = req.cookies.get('simni_session');

  if (sessionCookie?.value) {
    const verified = await verifySignedSessionToken(sessionCookie.value.trim());
    if (verified) {
      const actorUid = verified.uid;
      const actorName = verified.name || 'Unknown';
      const actorRole = verified.role;
      const wsId =
        verified.workspaceId ||
        (verified.assignedClass ? workspaceIdForClass(verified.assignedClass) : 'ws_admin');

      try {
        await bumpUserSessionVersionDAL({ uid: verified.uid, email: verified.email });
      } catch (svErr) {
        console.warn('[Session Logout] Gagal menaikkan sessionVersion:', svErr);
      }
      invalidateAccountsCache();

      const requestId = getOrGenerateCorrelationId(req);
      await logAuditEvent({
        requestId,
        actorUid,
        actorName,
        actorRole,
        action: 'AUTH_LOGOUT',
        workspaceId: wsId,
        status: 'success'
      });
    }
  }

  const response = NextResponse.json({
    success: true,
    message: 'Sesi server berhasil ditutup.'
  });

  response.cookies.set('simni_session', '', {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: new Date(0)
  });

  return response;
}
