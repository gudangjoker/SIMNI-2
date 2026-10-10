import { NextRequest, NextResponse } from 'next/server';
import { createSignedSessionToken, verifySignedSessionToken } from '@/lib/auth/session-token';
import { getAccountsDAL } from '@/lib/dal/accounts-dal';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
import { toSafeUserDTO } from '@/lib/security/dto';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const CreateSessionSchema = z.object({
  uid: z.string().min(1),
  email: z.string().email().optional()
});

/**
 * Server-Side Session API (Master Plan P0 - Section 3.1 & 3.2)
 * Client CANNOT create session cookies. Server signs and issues HttpOnly cookies.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = CreateSessionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Data autentikasi sesi tidak valid.', undefined, 400);
    }

    // Lookup authoritative user account from DAL or Preset (Source of Truth)
    let accounts = await getAccountsDAL().catch(() => PRESET_ACCOUNTS);
    if (!accounts || accounts.length === 0) {
      accounts = PRESET_ACCOUNTS;
    }

    const matchedUser = accounts.find(
      (a) => a.uid === parsed.data.uid || (parsed.data.email && a.email.toLowerCase() === parsed.data.email.toLowerCase())
    );

    if (!matchedUser) {
      return apiError('Akun pengguna tidak ditemukan dalam direktori sekolah yang sah.', undefined, 404);
    }

    const wsId = workspaceIdForClass(matchedUser.assignedClass);
    const signedToken = await createSignedSessionToken(matchedUser, wsId, 86400);

    const safeUser = toSafeUserDTO(matchedUser);

    const response = NextResponse.json({
      success: true,
      data: safeUser
    });

    // Set HttpOnly, Secure, SameSite=Lax cookie from server only
    response.cookies.set('simni_session', signedToken, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 86400
    });

    return response;
  } catch (err: unknown) {
    return apiError('Gagal menerbitkan sesi server aman.', err, 500);
  }
}

export async function GET(req: NextRequest) {
  try {
    const sessionCookie = req.cookies.get('simni_session');
    if (!sessionCookie?.value) {
      return apiError('Sesi tidak ditemukan.', undefined, 401);
    }

    const verified = await verifySignedSessionToken(sessionCookie.value);
    if (!verified) {
      return apiError('Sesi tidak sah atau telah kedaluwarsa.', undefined, 401);
    }

    return apiSuccess(toSafeUserDTO(verified));
  } catch (err: unknown) {
    return apiError('Gagal memverifikasi sesi.', err, 500);
  }
}

export async function DELETE() {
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
