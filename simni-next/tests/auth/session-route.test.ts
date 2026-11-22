import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/auth/session/route';
import { NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { getAccountsDAL } from '@/lib/dal/accounts-dal';
import { rateLimit } from '@/lib/security/rate-limit';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { UserSession } from '@/types/auth';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

vi.mock('@/lib/dal/accounts-dal', () => ({
  getAccountsDAL: vi.fn(),
  bumpUserSessionVersionDAL: vi.fn().mockResolvedValue(2),
}));

vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: vi.fn().mockResolvedValue({ allowed: true, remaining: 10, retryAfterSec: 0 }),
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

describe('POST /api/auth/session Endpoint Testing', () => {
  const mockAdminAuth = {
    verifyIdToken: vi.fn(),
    setCustomUserClaims: vi.fn().mockResolvedValue(undefined),
  };

  const knownUser: UserSession = {
    uid: 'UID_ZAINAB_123',
    name: 'Ustadzah Zainab',
    email: 'zainab@sekolah.id',
    role: 'guru_kelas',
    assignedClass: '3A',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminAuth: mockAdminAuth,
      adminDatabase: {},
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
    vi.mocked(rateLimit).mockResolvedValue({ allowed: true, retryAfterSec: 0 });
  });

  it('1. Permintaan tanpa idToken atau payload tidak valid harus mengembalikan status 400', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({}),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/idToken/);
  });

  it('2. ID Token palsu atau kadaluwarsa (verifyIdToken gagal) harus mengembalikan status 401', async () => {
    mockAdminAuth.verifyIdToken.mockRejectedValue(new Error('Firebase ID token has expired.'));

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'fake.expired.token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/Token autentikasi tidak valid/);
  });

  it('3. ID Token valid tetapi email/UID tidak terdaftar di direktori sekolah harus mengembalikan status 401', async () => {
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'UNKNOWN_UID_999',
      email: 'hacker@outside.com',
    });

    vi.mocked(getAccountsDAL).mockResolvedValue([knownUser]);

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'valid.token.unknown.user' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/tidak terdaftar dalam direktori sekolah/);
  });

  it('4. Akun dengan status tidak aktif harus ditolak dengan status 401', async () => {
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'INACTIVE_UID_555',
      email: 'nonaktif@sekolah.id',
    });

    const inactiveUser = {
      ...knownUser,
      uid: 'INACTIVE_UID_555',
      email: 'nonaktif@sekolah.id',
      status: 'pending_approval',
    };

    vi.mocked(getAccountsDAL).mockResolvedValue([inactiveUser as unknown as UserSession]);

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'valid.token.inactive.user' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/dinonaktifkan/);
  });

  it('5. Akun terdaftar dan token valid harus mengembalikan 200 dan menyetel cookie HttpOnly simni_session', async () => {
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: knownUser.uid,
      email: knownUser.email,
    });

    vi.mocked(getAccountsDAL).mockResolvedValue([knownUser]);

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'valid.firebase.id.token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.uid).toBe(knownUser.uid);
    expect(data.data.email).toBe(knownUser.email);
    expect(data.data.role).toBe('guru_kelas');

    // Pastikan cookie simni_session disetel dengan aman
    const sessionCookie = res.cookies.get('simni_session');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie?.value).toBeTruthy();
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.sameSite).toBe('lax');
    expect(sessionCookie?.maxAge).toBe(28800);

    // Pastikan sync custom claims ke Firebase Auth dipanggil
    expect(mockAdminAuth.setCustomUserClaims).toHaveBeenCalledWith(
      knownUser.uid,
      expect.objectContaining({
        role: 'guru_kelas',
        assignedClass: '3A',
      })
    );

    // Pastikan audit log tercatat
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_LOGIN',
        actorUid: knownUser.uid,
        status: 'success',
      })
    );
  });

  it('6. Kegagalan sinkronisasi custom claims harus gagal tertutup dengan status 503 tanpa Set-Cookie', async () => {
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: knownUser.uid,
      email: knownUser.email,
    });
    vi.mocked(getAccountsDAL).mockResolvedValue([knownUser]);
    mockAdminAuth.setCustomUserClaims.mockRejectedValueOnce(new Error('Firebase Auth service unavailable'));

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'valid.firebase.id.token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/Gagal menyinkronkan hak akses akun/);

    // Pastikan cookie simni_session TIDAK disetel
    const sessionCookie = res.cookies.get('simni_session');
    expect(sessionCookie).toBeUndefined();
  });

  it('7. REQUIRE_EMAIL_VERIFIED=true dengan email_verified=false harus ditolak dengan status 401', async () => {
    const originalEnv = process.env.REQUIRE_EMAIL_VERIFIED;
    process.env.REQUIRE_EMAIL_VERIFIED = 'true';

    try {
      mockAdminAuth.verifyIdToken.mockResolvedValue({
        uid: knownUser.uid,
        email: knownUser.email,
        email_verified: false,
      });
      vi.mocked(getAccountsDAL).mockResolvedValue([knownUser]);

      const req = new NextRequest('http://localhost:3000/api/auth/session', {
        method: 'POST',
        body: JSON.stringify({ idToken: 'valid.unverified.token' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.success).toBe(false);
      expect(data.error).toMatch(/Email akun belum terverifikasi/);

      const sessionCookie = res.cookies.get('simni_session');
      expect(sessionCookie).toBeUndefined();
    } finally {
      process.env.REQUIRE_EMAIL_VERIFIED = originalEnv;
    }
  });

  it('8. Pencocokan email-fallback (uid berbeda) dengan email_verified=false harus ditolak dengan status 403', async () => {
    mockAdminAuth.verifyIdToken.mockResolvedValue({
      uid: 'DIFFERENT_FIREBASE_UID_999',
      email: knownUser.email,
      email_verified: false,
    });
    vi.mocked(getAccountsDAL).mockResolvedValue([knownUser]);

    const req = new NextRequest('http://localhost:3000/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ idToken: 'valid.fallback.unverified.token' }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.error).toMatch(/Email belum diverifikasi/);
  });
});
