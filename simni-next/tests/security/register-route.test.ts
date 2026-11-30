import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';
import { POST } from '@/app/api/auth/register/route';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/security/rate-limit';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

vi.mock('@/lib/security/rate-limit', () => ({
  rateLimit: vi.fn(),
}));

const h = vi.hoisted(() => {
  const dbStore = new Map<string, unknown>();
  const failWritePaths = new Set<string>();
  const ref = (path: string) => ({
    get: async () => ({
      exists: () => dbStore.has(path),
      val: () => dbStore.get(path) ?? null,
    }),
    set: async (value: unknown) => {
      if (failWritePaths.has(path)) throw new Error(`write failed: ${path}`);
      dbStore.set(path, value);
    },
    remove: async () => {
      dbStore.delete(path);
    },
    transaction: async (cb: (current: unknown) => unknown) => {
      if (failWritePaths.has(path)) throw new Error(`write failed: ${path}`);
      const current = dbStore.has(path) ? dbStore.get(path) : null;
      const next = cb(current);
      if (next === undefined) {
        return { committed: false, snapshot: { val: () => current } };
      }
      dbStore.set(path, next);
      return { committed: true, snapshot: { val: () => next } };
    },
  });
  return { dbStore, failWritePaths, ref };
});

const TOKEN = `vtok_${'a'.repeat(48)}`;
const INVITE_CODE = 'INV-123456-1A';
const INVITE_HASH = createHash('sha256').update(INVITE_CODE).digest('hex');
const INVITE_PATH = `administrativeOperations/invites/${INVITE_HASH}`;
const TOKEN_PATH = `administrativeOperations/verifiedOtpTokens/${TOKEN}`;
const USERS_PATH = 'administrativeOperations/accounts/users';

const mockAuth = {
  createUser: vi.fn(),
  getUserByEmail: vi.fn(),
  deleteUser: vi.fn(),
};

function buildRequest(overrides: Record<string, unknown> = {}): NextRequest {
  return new NextRequest('http://localhost:3000/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      verificationToken: TOKEN,
      name: 'Guru Baru',
      email: 'guru@sekolah.id',
      slot: '1A',
      inviteCode: INVITE_CODE,
      password: 'PasswordKuat123!',
      ...overrides,
    }),
  });
}

function seedTokenAndInvite(inviteSlot = '1A', failedAttempts?: number) {
  h.dbStore.set(TOKEN_PATH, {
    email: 'guru@sekolah.id',
    expiresAt: Date.now() + 600_000,
    ...(failedAttempts !== undefined ? { failedAttempts } : {}),
  });
  h.dbStore.set(INVITE_PATH, {
    slot: inviteSlot,
    isUsed: false,
    expiresAt: Date.now() + 600_000,
  });
}

function pendingRegistrations(): Record<string, unknown>[] {
  return [...h.dbStore.entries()]
    .filter(([key]) => key.startsWith('administrativeOperations/pendingRegistrations/'))
    .map(([, value]) => value as Record<string, unknown>);
}

describe('Register API Security (tests/security/register-route.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.dbStore.clear();
    h.failWritePaths.clear();
    vi.mocked(rateLimit).mockResolvedValue({ allowed: true, retryAfterSec: 0 });
    mockAuth.getUserByEmail.mockRejectedValue({ code: 'auth/user-not-found' });
    mockAuth.createUser.mockResolvedValue({ uid: 'AUTH_UID_NEW' });
    mockAuth.deleteUser.mockResolvedValue(undefined);
    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: { ref: h.ref },
      adminAuth: mockAuth,
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
  });

  it('menolak path traversal pada verificationToken dengan 400 tanpa menyentuh RTDB', async () => {
    const res = await POST(buildRequest({ verificationToken: '../accounts/users' }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(h.dbStore.size).toBe(0);
  });

  it('menolak permintaan pendaftaran jika rate limit terlampaui (429)', async () => {
    vi.mocked(rateLimit).mockResolvedValueOnce({ allowed: false, retryAfterSec: 120 });

    const res = await POST(buildRequest());
    expect(res.status).toBe(429);
    expect(h.dbStore.size).toBe(0);
  });

  it('menolak pendaftaran jika slot tidak cocok dengan slot kode undangan dan melacak failedAttempts hingga menghapus token pada percobaan ke-5', async () => {
    seedTokenAndInvite('3A', 4);

    const res = await POST(buildRequest());
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/tidak berlaku untuk penugasan/);
    // Karena failedAttempts mencapai 5 (4 + 1), token harus dihapus
    expect(h.dbStore.has(TOKEN_PATH)).toBe(false);
  });

  it('menolak 409 bila email sudah terdaftar di Firebase Auth tanpa mengonsumsi undangan', async () => {
    seedTokenAndInvite();
    mockAuth.getUserByEmail.mockResolvedValue({ uid: 'EXISTING_UID' });

    const res = await POST(buildRequest());
    expect(res.status).toBe(409);

    const invite = h.dbStore.get(INVITE_PATH) as Record<string, unknown>;
    expect(invite.isUsed).toBe(false);
    expect(mockAuth.createUser).not.toHaveBeenCalled();
    expect(pendingRegistrations()).toHaveLength(0);
  });

  it('menolak 409 bila email sudah terdaftar di accounts/users tanpa mengonsumsi undangan', async () => {
    seedTokenAndInvite();
    h.dbStore.set(USERS_PATH, [
      {
        uid: 'OLD_UID',
        name: 'Guru Lama',
        email: 'GURU@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'active',
      },
    ]);

    const res = await POST(buildRequest());
    expect(res.status).toBe(409);

    const invite = h.dbStore.get(INVITE_PATH) as Record<string, unknown>;
    expect(invite.isUsed).toBe(false);
    expect(mockAuth.createUser).not.toHaveBeenCalled();
  });

  it('membalas 503 bila getUserByEmail gagal dengan error selain auth/user-not-found', async () => {
    seedTokenAndInvite();
    mockAuth.getUserByEmail.mockRejectedValue({ code: 'auth/internal-error' });

    const res = await POST(buildRequest());
    expect(res.status).toBe(503);

    const invite = h.dbStore.get(INVITE_PATH) as Record<string, unknown>;
    expect(invite.isUsed).toBe(false);
    expect(mockAuth.createUser).not.toHaveBeenCalled();
  });

  it('mengembalikan undangan dan membalas 503 bila createUser gagal (tanpa UID palsu)', async () => {
    seedTokenAndInvite();
    mockAuth.createUser.mockRejectedValue({ code: 'auth/operation-not-allowed' });

    const res = await POST(buildRequest());
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.success).toBe(false);

    const invite = h.dbStore.get(INVITE_PATH) as Record<string, unknown>;
    expect(invite.isUsed).toBe(false);
    expect(invite.usedBy).toBeUndefined();
    expect(pendingRegistrations()).toHaveLength(0);
    expect(h.dbStore.has(USERS_PATH)).toBe(false);
  });

  it('menghapus user Auth, mengembalikan undangan, dan membalas 503 bila penulisan accounts/users gagal', async () => {
    seedTokenAndInvite();
    h.failWritePaths.add(USERS_PATH);

    const res = await POST(buildRequest());
    expect(res.status).toBe(503);

    expect(mockAuth.deleteUser).toHaveBeenCalledWith('AUTH_UID_NEW');
    const invite = h.dbStore.get(INVITE_PATH) as Record<string, unknown>;
    expect(invite.isUsed).toBe(false);
    expect(pendingRegistrations()).toHaveLength(0);
  });

  it('menyimpan permohonan tanpa inviteCode asli dan akun pending tanpa assignedGradeLevel', async () => {
    seedTokenAndInvite('PJOK');

    const res = await POST(buildRequest({ slot: 'PJOK' }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.uid).toBe('AUTH_UID_NEW');

    const regs = pendingRegistrations();
    expect(regs).toHaveLength(1);
    expect(regs[0].inviteCode).toBeUndefined();
    expect(regs[0].uid).toBe('AUTH_UID_NEW');

    const users = h.dbStore.get(USERS_PATH) as Record<string, unknown>[];
    const created = users.find((u) => u.uid === 'AUTH_UID_NEW');
    expect(created).toBeDefined();
    expect(created?.role).toBe('guru_mapel');
    expect(created?.status).toBe('pending_approval');
    expect(created?.assignedGradeLevel).toBeUndefined();
  });

  it('menyemai PRESET_ACCOUNTS lebih dulu bila accounts/users masih kosong', async () => {
    seedTokenAndInvite('1A');

    const res = await POST(buildRequest());
    expect(res.status).toBe(200);

    const users = h.dbStore.get(USERS_PATH) as Record<string, unknown>[];
    expect(users).toHaveLength(PRESET_ACCOUNTS.length + 1);
    for (const preset of PRESET_ACCOUNTS) {
      expect(users.some((u) => u.uid === preset.uid)).toBe(true);
    }
    expect(users.some((u) => u.uid === 'AUTH_UID_NEW')).toBe(true);
  });
});
