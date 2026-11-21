import { describe, it, expect, vi, beforeEach } from 'vitest';
import { requireAuth, validateCsrfOrigin, _clearAccountsCacheForTesting } from '@/lib/auth/server-session';
import { createSignedSessionToken } from '@/lib/auth/session-token';
import { getAccountsDAL } from '@/lib/dal/accounts-dal';
import { cookies } from 'next/headers';
import { UserSession } from '@/types/auth';

vi.mock('@/lib/dal/accounts-dal', () => ({
  getAccountsDAL: vi.fn(),
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(),
}));

describe('Authorization & CSRF Protection (requireAuth & validateCsrfOrigin)', () => {
  const activeUser: UserSession = {
    uid: 'USR_GURU_1A',
    name: 'Ustadzah Aisyah',
    email: 'aisyah@sekolah.id',
    role: 'guru_kelas',
    assignedClass: '1A',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    _clearAccountsCacheForTesting();
  });

  describe('validateCsrfOrigin', () => {
    it('1. Method aman (GET, HEAD, OPTIONS) harus selalu lolos pemeriksaan CSRF', () => {
      const getReq = new Request('http://localhost:3000/api/grades', { method: 'GET' });
      expect(validateCsrfOrigin(getReq)).toBe(true);

      const headReq = new Request('http://localhost:3000/api/grades', { method: 'HEAD' });
      expect(validateCsrfOrigin(headReq)).toBe(true);

      const optionsReq = new Request('http://localhost:3000/api/grades', { method: 'OPTIONS' });
      expect(validateCsrfOrigin(optionsReq)).toBe(true);
    });

    it('2. POST dengan origin yang cocok dengan host harus lolos pemeriksaan CSRF', () => {
      const req = new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
        },
      });
      expect(validateCsrfOrigin(req)).toBe(true);
    });

    it('3. POST dengan origin asing (cross-origin CSRF) harus ditolak', () => {
      const req = new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://malicious-website.com',
        },
      });
      expect(validateCsrfOrigin(req)).toBe(false);
    });

    it('4. POST tanpa origin header harus memeriksa referer header', () => {
      const validRefererReq = new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          referer: 'http://localhost:3000/dashboard/input',
        },
      });
      expect(validateCsrfOrigin(validRefererReq)).toBe(true);

      const invalidRefererReq = new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          referer: 'http://attacker.com/exploit',
        },
      });
      expect(validateCsrfOrigin(invalidRefererReq)).toBe(false);
    });
  });

  describe('requireAuth', () => {
    it('5. Tanpa cookie atau token otentikasi harus mengembalikan status 401', async () => {
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue(undefined),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.session).toBeNull();
      expect(result.status).toBe(401);
      expect(result.error).toMatch(/Autentikasi gagal/);
    });

    it('6. POST lintas origin harus langsung ditolak dengan status 403 CSRF', async () => {
      const crossReq = new Request('http://localhost:3000/api/grades', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://evil-attacker.com',
        },
      });

      const result = await requireAuth(crossReq);
      expect(result.session).toBeNull();
      expect(result.status).toBe(403);
      expect(result.error).toMatch(/CSRF/);
    });

    it('7. Sesi valid tetapi peran tidak termasuk dalam allowedRoles harus mengembalikan status 403', async () => {
      const validToken = await createSignedSessionToken(activeUser, 'ws_kelas1a');
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: validToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(getAccountsDAL).mockResolvedValue([activeUser]);

      const req = new Request('http://localhost:3000/api/admin/operations', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      // Rute admin hanya mengizinkan superuser, akun adalah guru_kelas
      const result = await requireAuth(req, ['superuser']);
      expect(result.status).toBe(403);
      expect(result.error).toMatch(/Akses ditolak/);
    });

    it('8. Sesi valid tetapi akun telah dihapus dari DAL harus mengembalikan status 401', async () => {
      const validToken = await createSignedSessionToken(activeUser, 'ws_kelas1a');
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: validToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      // Akun tidak ada di direktori DAL
      vi.mocked(getAccountsDAL).mockResolvedValue([]);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.session).toBeNull();
      expect(result.status).toBe(401);
      expect(result.error).toMatch(/Akun pengguna tidak lagi terdaftar/);
    });

    it('9. Peran atau penugasan kelas yang telah berubah di DAL harus membatalkan sesi (401)', async () => {
      const validToken = await createSignedSessionToken(activeUser, 'ws_kelas1a');
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: validToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      // Di DAL akun telah diubah dari guru_kelas 1A menjadi guru_kelas 2A
      const modifiedAccount: UserSession = {
        ...activeUser,
        assignedClass: '2A',
      };
      vi.mocked(getAccountsDAL).mockResolvedValue([modifiedAccount]);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.session).toBeNull();
      expect(result.status).toBe(401);
      expect(result.error).toMatch(/Peran atau kelas akun telah diperbarui/);
    });

    it('10. Pengguna sah dengan peran yang cocok harus berhasil diautentikasi (200)', async () => {
      const validToken = await createSignedSessionToken(activeUser, 'ws_kelas1a');
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: validToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      vi.mocked(getAccountsDAL).mockResolvedValue([activeUser]);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.error).toBeUndefined();
      expect(result.session).not.toBeNull();
      expect(result.session?.uid).toBe(activeUser.uid);
      expect(result.session?.role).toBe(activeUser.role);
    });

    it('11. Sesi valid tetapi liveAccount di DAL berstatus non-aktif harus ditolak dengan status 401', async () => {
      _clearAccountsCacheForTesting();
      const validToken = await createSignedSessionToken(activeUser, 'ws_kelas1a');
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: validToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      const inactiveAccount: UserSession = {
        ...activeUser,
        status: 'inactive',
      };
      vi.mocked(getAccountsDAL).mockResolvedValue([inactiveAccount]);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.session).toBeNull();
      expect(result.status).toBe(401);
      expect(result.error).toMatch(/Akun dinonaktifkan/);
    });

    it('12. Sesi dengan sessionVersion (sv) lama harus ditolak 401 setelah revokasi sesi', async () => {
      _clearAccountsCacheForTesting();
      // Token dikeluarkan saat sv = 1
      const oldToken = await createSignedSessionToken(activeUser, 'ws_kelas1a', 3600, 1);
      vi.mocked(cookies).mockResolvedValue({
        get: vi.fn().mockReturnValue({ value: oldToken }),
      } as unknown as Awaited<ReturnType<typeof cookies>>);

      // Di DAL, sessionVersion sudah naik menjadi 2 (mis. pasca reset password / ubah assignment)
      const rotatedAccount: UserSession = {
        ...activeUser,
        sessionVersion: 2,
      };
      vi.mocked(getAccountsDAL).mockResolvedValue([rotatedAccount]);

      const req = new Request('http://localhost:3000/api/grades', {
        method: 'GET',
        headers: { host: 'localhost:3000' },
      });

      const result = await requireAuth(req);
      expect(result.session).toBeNull();
      expect(result.status).toBe(401);
      expect(result.error).toMatch(/Sesi telah dicabut/);
    });
  });
});
