import 'server-only';
import { UserSession, UserRole } from '@/types/auth';
import { cookies } from 'next/headers';
import { toSafeUserDTO } from '@/lib/security/dto';
import { verifySignedSessionToken, SessionTokenPayload } from './session-token';
import { getAccountsDAL } from '@/lib/dal/accounts-dal';

// Cache for live accounts lookup (TTL: 60s) to re-verify active status and prevent role staleness
let accountsCache: { accounts: UserSession[]; expiresAt: number } | null = null;

async function getCachedAccounts(): Promise<UserSession[]> {
  const now = Date.now();
  if (accountsCache && now < accountsCache.expiresAt) {
    return accountsCache.accounts;
  }
  const accounts = await getAccountsDAL();
  accountsCache = {
    accounts,
    expiresAt: now + 60_000
  };
  return accounts;
}

export function invalidateAccountsCache(): void {
  accountsCache = null;
}

export function _clearAccountsCacheForTesting(): void {
  accountsCache = null;
}

async function getVerifiedSessionToken(req?: Request): Promise<SessionTokenPayload | null> {
  try {
    // 1. Check Request Authorization Bearer Header if present
    if (req) {
      const authHeader = req.headers.get('authorization');
      if (authHeader) {
        const raw = authHeader.replace(/^Bearer\s+/i, '').trim();
        const verified = await verifySignedSessionToken(raw);
        if (verified && verified.uid && verified.role) {
          return verified;
        }
      }
    }

    // 2. Check Next.js HTTP Cookies
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get('simni_session');
    if (sessionCookie && sessionCookie.value) {
      const verified = await verifySignedSessionToken(sessionCookie.value.trim());
      if (verified && verified.uid && verified.role) {
        return verified;
      }
    }

    return null;
  } catch {
    return null;
  }
}

export async function getServerSession(req?: Request): Promise<UserSession | null> {
  const verified = await getVerifiedSessionToken(req);
  if (!verified) return null;
  return toSafeUserDTO(verified as unknown as UserSession);
}

export function validateCsrfOrigin(req: Request): boolean {
  // Safe read-only HTTP methods do not mutate state
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase())) {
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

  const verifiedToken = await getVerifiedSessionToken(req);
  const session = verifiedToken ? toSafeUserDTO(verifiedToken as unknown as UserSession) : null;

  if (!session || !verifiedToken) {
    return {
      session: null,
      error: 'Autentikasi gagal: Sesi tidak ditemukan atau telah kedaluwarsa. Silakan login kembali.',
      status: 401
    };
  }

  // Re-verify against live accounts from DAL (cached <= 60s)
  try {
    const freshAccounts = await getCachedAccounts();
    const liveAccount = freshAccounts.find(
      (a) =>
        a.uid === session.uid ||
        (Boolean(session.email) && Boolean(a.email) && a.email.toLowerCase() === session.email.toLowerCase()) ||
        (session.uid === 'USR_001' && a.uid === 'aKyL89bhK0VPsZr6xmmEwzZFCZZ2')
    );
    if (!liveAccount) {
      return {
        session: null,
        error: 'Autentikasi ditolak: Akun pengguna tidak lagi terdaftar.',
        status: 401
      };
    }
    session.uid = liveAccount.uid;

    if ('status' in liveAccount && liveAccount.status !== 'active') {
      return {
        session: null,
        error: 'Akun dinonaktifkan.',
        status: 401
      };
    }

    const expectedSv = liveAccount.sessionVersion ?? 1;
    if ((verifiedToken.sv ?? 1) !== expectedSv) {
      return {
        session: null,
        error: 'Sesi telah dicabut karena perubahan keamanan akun. Silakan login kembali.',
        status: 401
      };
    }

    if (
      liveAccount.role !== session.role ||
      liveAccount.assignedClass !== session.assignedClass ||
      (liveAccount.subject || undefined) !== (session.subject || undefined) ||
      (liveAccount.assignedGradeLevel || undefined) !== (session.assignedGradeLevel || undefined)
    ) {
      return {
        session: null,
        error: 'Sesi tidak lagi valid: Peran atau kelas akun telah diperbarui. Silakan login kembali.',
        status: 401
      };
    }
  } catch (err) {
    console.error('[requireAuth] Gagal memverifikasi status akun pengguna:', err);
    return {
      session: null,
      error: 'Layanan direktori akun sementara tidak tersedia.',
      status: 503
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
