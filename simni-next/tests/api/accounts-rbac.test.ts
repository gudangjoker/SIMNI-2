import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/accounts/route';
import { requireAuth } from '@/lib/auth/server-session';
import { getAccountsDAL, saveAccountsDAL } from '@/lib/dal/accounts-dal';
import { UserSession } from '@/types/auth';

const h = vi.hoisted(() => {
  const dbStore = new Map<string, unknown>();
  const ref = (path: string) => ({
    get: async () => ({
      exists: () => dbStore.has(path),
      val: () => dbStore.get(path) ?? null,
    }),
    set: async (value: unknown) => {
      dbStore.set(path, value);
    },
    remove: async () => {
      dbStore.delete(path);
    },
  });
  return { dbStore, ref };
});

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
  invalidateAccountsCache: vi.fn(),
  _clearAccountsCacheForTesting: vi.fn(),
}));

vi.mock('@/lib/dal/accounts-dal', () => ({
  getAccountsDAL: vi.fn(),
  saveAccountsDAL: vi.fn(),
  updateUserAssignmentDAL: vi.fn(),
}));

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(() => ({
    adminDatabase: { ref: h.ref },
    adminAuth: {
      setCustomUserClaims: vi.fn().mockResolvedValue(undefined),
      revokeRefreshTokens: vi.fn().mockResolvedValue(undefined),
    },
  })),
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

const INVITE_PREFIX = 'administrativeOperations/invites/';
const REG_PREFIX = 'administrativeOperations/pendingRegistrations/';

function inviteKeys(): string[] {
  return [...h.dbStore.keys()].filter((k) => k.startsWith(INVITE_PREFIX));
}

function postAccounts(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/accounts', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function sessionFor(role: UserSession['role'], uid: string, assignedClass: UserSession['assignedClass'] = '1A') {
  return {
    session: {
      uid,
      name: `Aktor ${role}`,
      email: `${uid}@sekolah.id`,
      role,
      assignedClass,
    },
  };
}

describe('Accounts API - Boundary hak akses operator (tests/api/accounts-rbac.test.ts)', () => {
  let accountsStore: UserSession[] = [];

  beforeEach(() => {
    h.dbStore.clear();
    accountsStore = [];

    vi.mocked(getAccountsDAL).mockImplementation(async () => accountsStore.map((a) => ({ ...a })));
    vi.mocked(saveAccountsDAL).mockImplementation(async (list: UserSession[]) => {
      accountsStore = list.map((a) => ({ ...a }));
      return true;
    });
  });

  it('1. Operator tidak boleh membuat undangan slot Kepala Sekolah (403, tanpa penulisan)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);

    const res = await POST(postAccounts({ action: 'create_invite', slot: 'Kepala Sekolah' }));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toContain('Operator hanya berwenang membuat undangan slot guru kelas atau guru mapel');
    expect(inviteKeys()).toHaveLength(0);
  });

  it('2. Operator tidak boleh membuat undangan slot Operator (403, tanpa penulisan)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);

    const res = await POST(postAccounts({ action: 'create_invite', slot: 'Operator' }));
    expect(res.status).toBe(403);
    expect(inviteKeys()).toHaveLength(0);
  });

  it('3. Operator tidak boleh menyetujui permohonan slot Kepala Sekolah (403 sebelum regRef.set)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    h.dbStore.set(`${REG_PREFIX}REG_KEPSEK`, {
      uid: 'REG_KEPSEK',
      name: 'Calon Kepala Sekolah',
      email: 'calon.kepsek@sekolah.id',
      slot: 'Kepala Sekolah',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_KEPSEK' }));
    expect(res.status).toBe(403);
    const data = await res.json();
    expect(data.error).toContain('Operator hanya berwenang menyetujui permohonan guru kelas atau guru mapel');

    const stored = h.dbStore.get(`${REG_PREFIX}REG_KEPSEK`) as Record<string, unknown>;
    expect(stored.status).toBe('pending');
    expect(saveAccountsDAL).not.toHaveBeenCalled();
  });

  it('4. Operator tidak boleh menyetujui permohonan yang emailnya milik akun superuser (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'SUPER_UID',
        name: 'Superuser',
        email: 'super@sekolah.id',
        role: 'superuser',
        assignedClass: '1A',
        status: 'active',
      },
    ];
    h.dbStore.set(`${REG_PREFIX}REG_EMAIL`, {
      uid: 'REG_EMAIL',
      name: 'Penyusup',
      email: 'SUPER@sekolah.id',
      slot: '1A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_EMAIL' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();

    const stored = h.dbStore.get(`${REG_PREFIX}REG_EMAIL`) as Record<string, unknown>;
    expect(stored.status).toBe('pending');
  });

  it('5. Operator tidak boleh mengaktifkan akun superuser nonaktif lewat approve_registration (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'SUPER_INACTIVE',
        name: 'Superuser Nonaktif',
        email: 'super.inactive@sekolah.id',
        role: 'superuser',
        assignedClass: '1A',
        status: 'inactive',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'SUPER_INACTIVE' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    expect(accountsStore[0].status).toBe('inactive');
  });

  it('6. Operator tidak boleh mengaktifkan akun guru berstatus inactive (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_INACTIVE',
        name: 'Guru Nonaktif',
        email: 'guru.inactive@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'inactive',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'GURU_INACTIVE' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
  });

  it('7. Permohonan berstatus approved tidak boleh disetujui ulang (409)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('superuser', 'SUPER_UID') as never);
    h.dbStore.set(`${REG_PREFIX}REG_DONE`, {
      uid: 'REG_DONE',
      name: 'Sudah Disetujui',
      email: 'sudah@sekolah.id',
      slot: '1A',
      status: 'approved',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_DONE' }));
    expect(res.status).toBe(409);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
  });

  it('8. Alur sah: superuser membuat undangan Kepala Sekolah (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('superuser', 'SUPER_UID') as never);

    const res = await POST(postAccounts({ action: 'create_invite', slot: 'Kepala Sekolah' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.slot).toBe('Kepala Sekolah');
    expect(inviteKeys()).toHaveLength(1);
  });

  it('9. Alur sah: operator menyetujui permohonan guru kelas (200, akun aktif)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    h.dbStore.set(`${REG_PREFIX}REG_GURU`, {
      uid: 'REG_GURU',
      name: 'Guru Baru',
      email: 'guru.baru@sekolah.id',
      slot: '1A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_GURU' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.data.status).toBe('approved');

    const created = accountsStore.find((a) => a.uid === 'REG_GURU');
    expect(created).toBeDefined();
    expect(created?.role).toBe('guru_kelas');
    expect(created?.status).toBe('active');
  });

  it('10. Alur sah: superuser mengaktifkan kembali akun inactive (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('superuser', 'SUPER_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_INACTIVE',
        name: 'Guru Nonaktif',
        email: 'guru.inactive@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'inactive',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'GURU_INACTIVE' }));
    expect(res.status).toBe(200);
    expect(accountsStore[0].status).toBe('active');
  });

  it('11. Alur sah: operator mengaktifkan guru berstatus pending_approval lewat existingAccountIdx (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_PENDING',
        name: 'Guru Menunggu',
        email: 'guru.pending@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'pending_approval',
        sessionVersion: 3,
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'GURU_PENDING' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.data.status).toBe('approved');
    expect(accountsStore[0].status).toBe('active');
    expect(accountsStore[0].sessionVersion).toBe(4);
  });

  it('12. Operator ditolak mengaktifkan akun guru berstatus inactive lewat existingAccountIdx (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_INACTIVE',
        name: 'Guru Nonaktif',
        email: 'guru.inactive@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'inactive',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'GURU_INACTIVE' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    expect(accountsStore[0].status).toBe('inactive');
  });

  it('13. Operator ditolak mengaktifkan akun guru berstatus suspended lewat existingAccountIdx (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_SUSPENDED',
        name: 'Guru Suspended',
        email: 'guru.suspended@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'suspended',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'GURU_SUSPENDED' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    expect(accountsStore[0].status).toBe('suspended');
  });

  it('14. Operator ditolak menyetujui permohonan baru yang emailnya milik akun inactive (403, tanpa penulisan)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_INACTIVE',
        name: 'Guru Nonaktif',
        email: 'guru.inactive@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'inactive',
      },
    ];
    h.dbStore.set(`${REG_PREFIX}REG_INACTIVE`, {
      uid: 'REG_INACTIVE',
      name: 'Guru Nonaktif',
      email: 'guru.inactive@sekolah.id',
      slot: '2A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_INACTIVE' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    const stored = h.dbStore.get(`${REG_PREFIX}REG_INACTIVE`) as Record<string, unknown>;
    expect(stored.status).toBe('pending');
    expect(accountsStore[0].status).toBe('inactive');
  });

  it('15. Operator ditolak menyetujui permohonan baru yang emailnya milik akun suspended (403, tanpa penulisan)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_SUSPENDED',
        name: 'Guru Suspended',
        email: 'guru.suspended@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'suspended',
      },
    ];
    h.dbStore.set(`${REG_PREFIX}REG_SUSPENDED`, {
      uid: 'REG_SUSPENDED',
      name: 'Guru Suspended',
      email: 'guru.suspended@sekolah.id',
      slot: '2A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_SUSPENDED' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    const stored = h.dbStore.get(`${REG_PREFIX}REG_SUSPENDED`) as Record<string, unknown>;
    expect(stored.status).toBe('pending');
  });

  it('16. Operator ditolak bila salah satu dari beberapa akun tertaut berstatus inactive (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_PENDING',
        name: 'Guru Menunggu',
        email: 'guru.duplikat@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'pending_approval',
      },
      {
        uid: 'GURU_INACTIVE_DUP',
        name: 'Guru Nonaktif',
        email: 'guru.duplikat@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'inactive',
      },
    ];
    h.dbStore.set(`${REG_PREFIX}REG_DUP`, {
      uid: 'REG_DUP',
      name: 'Guru Duplikat',
      email: 'guru.duplikat@sekolah.id',
      slot: '2A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_DUP' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
  });

  it('17. Alur normal: operator menyetujui permohonan baru yang tertaut akun pending_approval (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'GURU_PENDING',
        name: 'Guru Menunggu',
        email: 'guru.pending@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'pending_approval',
      },
    ];
    h.dbStore.set(`${REG_PREFIX}REG_PENDING`, {
      uid: 'GURU_PENDING',
      name: 'Guru Menunggu',
      email: 'guru.pending@sekolah.id',
      slot: '2A',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_PENDING' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.data.status).toBe('approved');
    expect(accountsStore[0].status).toBe('active');
  });

  it('18. Operator ditolak mengaktifkan akun kepala_sekolah pending_approval lewat existingAccountIdx (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'KEPSEK_PENDING',
        name: 'Calon Kepala Sekolah',
        email: 'kepsek.pending@sekolah.id',
        role: 'kepala_sekolah',
        assignedClass: '1A',
        status: 'pending_approval',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'KEPSEK_PENDING' }));
    expect(res.status).toBe(403);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    expect(accountsStore[0].status).toBe('pending_approval');
  });

  it('19. Guru mapel tanpa assignedGradeLevel ditolak 400 tanpa penulisan', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('superuser', 'SUPER_UID') as never);
    h.dbStore.set(`${REG_PREFIX}REG_MAPEL`, {
      uid: 'REG_MAPEL',
      name: 'Guru PJOK',
      email: 'pjok@sekolah.id',
      slot: 'PJOK',
      status: 'pending',
    });

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'REG_MAPEL' }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('assignedGradeLevel');
    expect(saveAccountsDAL).not.toHaveBeenCalled();

    const stored = h.dbStore.get(`${REG_PREFIX}REG_MAPEL`) as Record<string, unknown>;
    expect(stored.status).toBe('pending');
  });

  it('20. Guru mapel disetujui dengan assignedGradeLevel dari penyetuju (tanpa default all)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('superuser', 'SUPER_UID') as never);
    h.dbStore.set(`${REG_PREFIX}REG_MAPEL_OK`, {
      uid: 'REG_MAPEL_OK',
      name: 'Guru PJOK',
      email: 'pjok.ok@sekolah.id',
      slot: 'PJOK',
      status: 'pending',
    });

    const res = await POST(
      postAccounts({
        action: 'approve_registration',
        regId: 'REG_MAPEL_OK',
        assignedGradeLevel: '4-6',
      })
    );
    expect(res.status).toBe(200);

    const created = accountsStore.find((a) => a.uid === 'REG_MAPEL_OK');
    expect(created?.role).toBe('guru_mapel');
    expect(created?.assignedGradeLevel).toBe('4-6');
    expect(created?.status).toBe('active');
  });

  it('21. Akun guru mapel pending tanpa assignedGradeLevel ditolak 400 lewat existingAccountIdx', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'MAPEL_PENDING',
        name: 'Guru Mapel Menunggu',
        email: 'mapel.pending@sekolah.id',
        role: 'guru_mapel',
        assignedClass: '1A',
        subject: 'PJOK',
        status: 'pending_approval',
      },
    ];

    const res = await POST(postAccounts({ action: 'approve_registration', regId: 'MAPEL_PENDING' }));
    expect(res.status).toBe(400);
    expect(saveAccountsDAL).not.toHaveBeenCalled();
    expect(accountsStore[0].status).toBe('pending_approval');
  });

  it('22. Akun guru mapel pending diaktifkan dengan assignedGradeLevel lewat existingAccountIdx', async () => {
    vi.mocked(requireAuth).mockResolvedValue(sessionFor('operator', 'OP_UID') as never);
    accountsStore = [
      {
        uid: 'MAPEL_PENDING_OK',
        name: 'Guru Mapel Menunggu',
        email: 'mapel.ok@sekolah.id',
        role: 'guru_mapel',
        assignedClass: '1A',
        subject: 'PJOK',
        status: 'pending_approval',
      },
    ];

    const res = await POST(
      postAccounts({
        action: 'approve_registration',
        regId: 'MAPEL_PENDING_OK',
        assignedGradeLevel: '1-3',
      })
    );
    expect(res.status).toBe(200);
    expect(accountsStore[0].status).toBe('active');
    expect(accountsStore[0].assignedGradeLevel).toBe('1-3');
  });
});
