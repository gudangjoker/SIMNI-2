import 'server-only';
import { UserSession, UserRole } from '@/types/auth';
import { cookies, headers } from 'next/headers';
import { toSafeUserDTO } from '@/lib/security/dto';
import { verifySignedSessionToken } from './session-token';

export async function getServerSession(req?: Request): Promise<UserSession | null> {
  try {
    // 1. Check Request Authorization Header or custom Session Header
    if (req) {
      const authHeader = req.headers.get('authorization') || req.headers.get('x-simni-session');
      if (authHeader) {
        const raw = authHeader.replace(/^Bearer\s+/i, '').trim();
        const verified = await verifySignedSessionToken(raw);
        if (verified && verified.uid && verified.role) {
          return toSafeUserDTO(verified as unknown as UserSession);
        }
      }
    }

    // 2. Check Next.js HTTP Cookies
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('simni_session');
    if (sessionCookie && sessionCookie.value) {
      const verified = await verifySignedSessionToken(sessionCookie.value.trim());
      if (verified && verified.uid && verified.role) {
        return toSafeUserDTO(verified as unknown as UserSession);
      }
    }

    // 3. Check Next.js Headers
    const headerStore = await headers();
    const sessionHeader = headerStore.get('x-simni-session');
    if (sessionHeader) {
      const verified = await verifySignedSessionToken(sessionHeader.trim());
      if (verified && verified.uid && verified.role) {
        return toSafeUserDTO(verified as unknown as UserSession);
      }
    }

    return null;
  } catch {
    return null;
  }
}

export function validateCsrfOrigin(req: Request): boolean {
  // Safe read-only HTTP methods do not mutate state
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
    return true;
  }

  // If custom session header exists, CORS prevents cross-origin requests without explicit preflight
  if (req.headers.get('x-simni-session')) {
    return true;
  }

  const host = req.headers.get('host') || req.headers.get('x-forwarded-host');
  const origin = req.headers.get('origin');

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        return true;
      }
    } catch {
      return false;
    }
  }

  const referer = req.headers.get('referer');
  if (referer && host) {
    try {
      const refererHost = new URL(referer).host;
      if (refererHost === host) {
        return true;
      }
    } catch {
      return false;
    }
  }

  // In Next.js local/SSR internal invocation, origin or referer might be absent for non-browser tests
  if (!origin && !referer && process.env.NODE_ENV === 'test') {
    return true;
  }

  return false;
}

export async function requireAuth(
  req?: Request,
  allowedRoles?: UserRole[]
): Promise<{ session: UserSession | null; error?: string; status?: number }> {
  if (req && !validateCsrfOrigin(req)) {
    return {
      session: null,
      error: 'Pelanggaran keamanan CSRF: Permintaan mutasi data dari origin tidak sah.',
      status: 403
    };
  }

  const session = await getServerSession(req);

  if (!session) {
    return {
      session: null,
      error: 'Autentikasi gagal: Sesi tidak ditemukan atau telah kedaluwarsa. Silakan login kembali.',
      status: 401
    };
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return {
      session,
      error: `Akses ditolak: Peran '${session.role}' tidak memiliki izin untuk tindakan ini.`,
      status: 403
    };
  }

  return { session };
}
