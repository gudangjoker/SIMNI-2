import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/auth/register/route';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/security/rate-limit';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: vi.fn(),
}));

describe('Register API Security (tests/security/register-route.test.ts)', () => {
  const mockRef = {
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
    transaction: vi.fn(),
  };

  const mockAdminDatabase = {
    ref: vi.fn().mockReturnValue(mockRef),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(rateLimit).mockResolvedValue({ allowed: true, retryAfterSec: 0 });
    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: mockAdminDatabase,
      adminAuth: {},
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
  });

  it('menolak path traversal pada verificationToken dengan 400 tanpa menyentuh RTDB', async () => {
    const req = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        verificationToken: '../accounts/users',
        name: 'Attacker',
        email: 'attacker@evil.com',
        slot: '1A',
        inviteCode: 'INV-123456-1A',
        password: 'PasswordKuat123!',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(mockAdminDatabase.ref).not.toHaveBeenCalled();
    expect(mockRef.remove).not.toHaveBeenCalled();
  });

  it('menolak permintaan pendaftaran jika rate limit terlampaui (429)', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({ allowed: false, retryAfterSec: 120 });

    const req = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        verificationToken: `vtok_${'a'.repeat(48)}`,
        name: 'Guru Baru',
        email: 'guru@sekolah.id',
        slot: '1A',
        inviteCode: 'INV-123456-1A',
        password: 'PasswordKuat123!',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(429);
    expect(mockAdminDatabase.ref).not.toHaveBeenCalled();
  });
});
