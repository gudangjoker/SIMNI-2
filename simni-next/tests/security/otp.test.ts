import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '@/app/api/auth/otp/route';
import { NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/security/rate-limit';
import { createHmac } from 'crypto';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: vi.fn(),
}));

vi.mock('@/lib/email/send-email', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/accounts-dal', () => ({
  bumpUserSessionVersionDAL: vi.fn().mockResolvedValue(2),
}));

describe('OTP & Password Recovery Security (tests/security/otp.test.ts)', () => {
  let storedOtpData: Record<string, unknown> | null = null;

  const mockOtpRef = {
    get: vi.fn(),
    transaction: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
  };

  const mockAdminDatabase = {
    ref: vi.fn().mockReturnValue(mockOtpRef),
  };

  const mockAdminAuth = {
    getUserByEmail: vi.fn().mockResolvedValue({ uid: 'USR_TEST_123' }),
    updateUser: vi.fn().mockResolvedValue(undefined),
    revokeRefreshTokens: vi.fn().mockResolvedValue(undefined),
  };

  function computeTestHash(code: string): string {
    const secret = process.env.SESSION_SECRET || 'simni-vitest-test-session-secret-strictly-min-32-chars-long';
    return createHmac('sha256', secret).update(code.trim()).digest('hex');
  }

  beforeEach(() => {
    vi.clearAllMocks();
    storedOtpData = null;

    mockOtpRef.get.mockImplementation(async () => ({
      val: () => storedOtpData,
      exists: () => Boolean(storedOtpData),
    }));

    mockOtpRef.transaction.mockImplementation(async (updateFn: (current: Record<string, unknown> | null) => Record<string, unknown> | null) => {
      // RTDB behavior: initial invocation with null (cold local cache)
      const firstPass = updateFn(null);
      if (firstPass === undefined) {
        return { committed: false };
      }
      // Retry with actual data
      const next = updateFn(storedOtpData);
      storedOtpData = next;
      return { committed: true };
    });

    mockOtpRef.set.mockImplementation(async (data: Record<string, unknown>) => {
      storedOtpData = data;
    });

    mockOtpRef.remove.mockImplementation(async () => {
      storedOtpData = null;
    });

    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: mockAdminDatabase,
      adminAuth: mockAdminAuth,
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);

    vi.mocked(rateLimit).mockResolvedValue({ allowed: true, retryAfterSec: 0 });
  });

  describe('Pengiriman OTP (action: send)', () => {
    it('1. Respons pengiriman OTP tidak boleh membocorkan debugOtp atau kode mentah', async () => {
      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.debugOtp).toBeUndefined();
      expect(data.code).toBeUndefined();
      expect(data.otp).toBeUndefined();
      expect(data.message).toBeDefined();

      // Kode tersimpan di DB harus berupa hash, bukan plain text
      expect(storedOtpData).not.toBeNull();
      const codeHash = String(storedOtpData?.codeHash || '');
      expect(codeHash.length).toBe(64); // SHA-256 hex string
    });

    it('2. Cooldown 60 detik mencegah pengiriman ulang beruntun (429)', async () => {
      storedOtpData = {
        createdAt: Date.now() - 10_000, // 10 detik lalu (< 60s)
        codeHash: 'hash123',
        expiresAt: Date.now() + 600_000,
      };

      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(429);
      const data = await res.json();
      expect(data.error).toMatch(/Mohon tunggu/);
    });

    it('3. Rate limit email terlampaui harus mengembalikan status 429', async () => {
      vi.mocked(rateLimit).mockResolvedValueOnce({
        allowed: false,
        retryAfterSec: 300,
      });

      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'send',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(429);
      const data = await res.json();
      expect(data.error).toMatch(/Batas pengiriman OTP/);
    });
  });

  describe('Verifikasi OTP (action: verify)', () => {
    it('4. 5 kali tebakan salah mengunci dan membatalkan OTP (record dihancurkan)', async () => {
      const realOtp = '839201';
      storedOtpData = {
        codeHash: computeTestHash(realOtp),
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 600_000,
      };

      // 4 tebakan salah pertama (attempts 1 s/d 4)
      for (let i = 1; i <= 4; i++) {
        const req = new NextRequest('http://localhost:3000/api/auth/otp', {
          method: 'POST',
          body: JSON.stringify({
            action: 'verify',
            purpose: 'reset-password',
            email: 'guru@sekolah.id',
            otp: '000000',
            newPassword: 'PasswordBaru123!',
          }),
        });

        const res = await POST(req);
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toMatch(/Kode OTP salah/);
      }

      // Tebakan salah ke-5: harus membatalkan kode secara permanen (attempts >= 5)
      const req5 = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: '000000',
          newPassword: 'PasswordBaru123!',
        }),
      });

      const res5 = await POST(req5);
      expect(res5.status).toBe(429);
      const data5 = await res5.json();
      expect(data5.error).toMatch(/Batas percobaan salah terlampaui/);

      // Record harus null (dihapus dari basis data)
      expect(storedOtpData).toBeNull();
    });

    it('5. Kode OTP hanya bisa digunakan 1 kali (single-use)', async () => {
      const validCode = '456789';
      storedOtpData = {
        codeHash: computeTestHash(validCode),
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 600_000,
      };

      // Verifikasi pertama dengan kode benar
      const req1 = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: validCode,
          newPassword: 'PasswordBaru123!',
        }),
      });

      const res1 = await POST(req1);
      expect(res1.status).toBe(200);
      const data1 = await res1.json();
      expect(data1.success).toBe(true);
      expect(data1.message).toBeDefined();

      // Kode telah dikonsumsi (storedOtpData menjadi null)
      expect(storedOtpData).toBeNull();

      // Verifikasi kedua dengan kode yang sama persis: harus ditolak (sudah tidak ada)
      const req2 = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: validCode,
          newPassword: 'PasswordBaru123!',
        }),
      });

      const res2 = await POST(req2);
      expect(res2.status).toBe(400);
      const data2 = await res2.json();
      expect(data2.error).toMatch(/tidak ditemukan atau telah digunakan/);
    });

    it('6. Kode OTP kedaluwarsa harus ditolak dengan status 400', async () => {
      storedOtpData = {
        codeHash: computeTestHash('112233'),
        attempts: 0,
        createdAt: Date.now() - 700_000,
        expiresAt: Date.now() - 100_000, // kedaluwarsa
      };

      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: '112233',
          newPassword: 'PasswordBaru123!',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/telah kedaluwarsa/);
    });

    it('7. Callback transaksi tidak mengembalikan undefined saat current null dan retry menentukan hasil', async () => {
      const validCode = '998877';
      storedOtpData = {
        codeHash: computeTestHash(validCode),
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 600_000,
      };

      let callbackInvocationCount = 0;
      let firstCallResult: unknown = 'uninvoked';

      mockOtpRef.transaction.mockImplementationOnce(async (cb: (current: Record<string, unknown> | null) => unknown) => {
        // Panggilan pertama: cache lokal null
        callbackInvocationCount++;
        firstCallResult = cb(null);

        // Pastikan panggilan pertama TIDAK undefined (tidak membatalkan transaksi)
        expect(firstCallResult).toBeNull();

        // Panggilan kedua: data sebenarnya dari server
        callbackInvocationCount++;
        const secondCallResult = cb(storedOtpData);
        storedOtpData = secondCallResult as Record<string, unknown> | null;
        return { committed: true };
      });

      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: validCode,
          newPassword: 'PasswordBaru123!',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.message).toBeDefined();

      expect(callbackInvocationCount).toBe(2);
      expect(firstCallResult).toBeNull();
      expect(storedOtpData).toBeNull();
    });

    it('8. Kata sandi 5 karakter ditolak 400 dan record OTP TIDAK terhapus (pre-validation)', async () => {
      const validCode = '123456';
      const initialRecord = {
        codeHash: computeTestHash(validCode),
        attempts: 0,
        createdAt: Date.now(),
        expiresAt: Date.now() + 600_000,
      };
      storedOtpData = { ...initialRecord };

      const req = new NextRequest('http://localhost:3000/api/auth/otp', {
        method: 'POST',
        body: JSON.stringify({
          action: 'verify',
          purpose: 'reset-password',
          email: 'guru@sekolah.id',
          otp: validCode,
          newPassword: '12345', // 5 karakter
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe('Kata sandi baru wajib 10-128 karakter.');

      // Transaksi tidak pernah dijalankan dan record OTP tetap utuh
      expect(mockOtpRef.transaction).not.toHaveBeenCalled();
      expect(storedOtpData).toEqual(initialRecord);
    });
  });
});
