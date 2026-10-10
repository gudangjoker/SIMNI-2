import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, GET } from '@/app/api/attendance/route';
import { requireAuth } from '@/lib/auth/server-session';
import { getStudentsDAL } from '@/lib/dal/students-dal';
import { dalUpdate, DalError } from '@/lib/dal/core';
import { ProcessedMutationRecord } from '@/lib/security/idempotency';
import { Student } from '@/types/student';

// In-memory store for idempotency testing
let idempotencyStore: Record<string, ProcessedMutationRecord> = {};

const mockMutationRef = {
  transaction: vi.fn(async (updateFn: (current: ProcessedMutationRecord | null) => ProcessedMutationRecord | undefined) => {
    const key = mockMutationRef.currentPath;
    const current = idempotencyStore[key] || null;
    const next = updateFn(current);
    if (next === undefined) {
      return { committed: false, snapshot: { exists: () => Boolean(current), val: () => current } };
    }
    idempotencyStore[key] = next;
    return { committed: true, snapshot: { exists: () => true, val: () => next } };
  }),
  get: vi.fn(async () => {
    const key = mockMutationRef.currentPath;
    const val = idempotencyStore[key] || null;
    return { exists: () => Boolean(val), val: () => val };
  }),
  set: vi.fn(async (record: ProcessedMutationRecord) => {
    const key = mockMutationRef.currentPath;
    idempotencyStore[key] = record;
  }),
  remove: vi.fn(async () => {
    const key = mockMutationRef.currentPath;
    delete idempotencyStore[key];
  }),
  currentPath: '',
};

const mockAdminDatabase = {
  ref: vi.fn((path: string) => {
    mockMutationRef.currentPath = path;
    return mockMutationRef;
  }),
};

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: () => ({
    adminDatabase: mockAdminDatabase,
    adminAuth: {},
    adminApp: {},
  }),
}));

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
}));

vi.mock('@/lib/dal/students-dal', () => ({
  getStudentsDAL: vi.fn(),
}));

vi.mock('@/lib/dal/core', () => ({
  dalGet: vi.fn(),
  dalUpdate: vi.fn(),
  DalError: class DalError extends Error {
    public code: string;
    public path: string;
    constructor(message: string, code: string = 'UNKNOWN', path: string = '') {
      super(message);
      this.name = 'DalError';
      this.code = code;
      this.path = path;
    }
  },
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

describe('Attendance API Route (tests/api/attendance-route.test.ts)', () => {
  const existingStudent: Student = {
    ID_Siswa: 'SISWA_001',
    NISN: '0011223344',
    'Nama Lengkap': 'Ahmad Fauzi',
    Kelas: '1A',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    idempotencyStore = {};

    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'GURU_1A_UID',
        name: 'Wali Kelas 1A',
        email: 'guru1a@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '1A',
      },
    });

    vi.mocked(getStudentsDAL).mockResolvedValue({
      '0011223344': existingStudent,
    });

    vi.mocked(dalUpdate).mockResolvedValue(true);
  });

  it('1. guru_kelas 1A mencoba menulis presensi kelas 1B -> 403', async () => {
    const payload = {
      classId: '1B',
      academicYear: '2026-2027',
      records: [
        {
          Tanggal: '2026-10-06',
          NISN: '0011223344',
          'Nama Lengkap': 'Ahmad Fauzi',
          Status: 'Hadir',
          Kelas: '1B',
        },
      ],
    };

    const req = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('Akses ditolak');
  });

  it('2. NISN yang bukan siswa di kelas tersebut -> 400', async () => {
    const payload = {
      classId: '1A',
      academicYear: '2026-2027',
      records: [
        {
          Tanggal: '2026-10-06',
          NISN: '9999999999', // bukan siswa 1A
          'Nama Lengkap': 'Siswa Tidak Dikenal',
          Status: 'Hadir',
          Kelas: '1A',
        },
      ],
    };

    const req = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('NISN 9999999999 bukan siswa kelas 1A');
  });

  it('3. Status selain Hadir/Sakit/Izin/Alpa -> 400', async () => {
    const payload = {
      classId: '1A',
      academicYear: '2026-2027',
      records: [
        {
          Tanggal: '2026-10-06',
          NISN: '0011223344',
          'Nama Lengkap': 'Ahmad Fauzi',
          Status: 'Bolos', // invalid enum
          Kelas: '1A',
        },
      ],
    };

    const req = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('Data presensi tidak valid');
  });

  it('4. DalError dilempar oleh DAL -> 503 (Fail-Closed)', async () => {
    vi.mocked(dalUpdate).mockRejectedValueOnce(new DalError('Koneksi RTDB terputus', 'WRITE_FAILED', 'Presensi'));

    const payload = {
      classId: '1A',
      academicYear: '2026-2027',
      records: [
        {
          Tanggal: '2026-10-06',
          NISN: '0011223344',
          'Nama Lengkap': 'Ahmad Fauzi',
          Status: 'Hadir',
          Kelas: '1A',
        },
      ],
    };

    const req = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    const res = await POST(req);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('Penyimpanan sementara tidak tersedia');
  });

  it('5. Header x-mutation-id yang sama dikirim dua kali -> tersimpan sekali, respons kedua 200', async () => {
    const mutationId = 'mut_att_20261006_unique_01';
    const payload = {
      classId: '1A',
      academicYear: '2026-2027',
      records: [
        {
          Tanggal: '2026-10-06',
          NISN: '0011223344',
          'Nama Lengkap': 'Ahmad Fauzi',
          Status: 'Hadir',
          Kelas: '1A',
        },
      ],
    };

    // Panggilan pertama
    const req1 = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      headers: {
        'x-mutation-id': mutationId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const res1 = await POST(req1);
    expect(res1.status).toBe(200);
    const body1 = await res1.json();
    expect(body1.success).toBe(true);
    expect(body1.data.savedCount).toBe(1);
    expect(dalUpdate).toHaveBeenCalledTimes(1);

    // Panggilan kedua dengan header x-mutation-id yang sama
    const req2 = new NextRequest('http://localhost:3000/api/attendance', {
      method: 'POST',
      headers: {
        'x-mutation-id': mutationId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const res2 = await POST(req2);
    expect(res2.status).toBe(200);
    const body2 = await res2.json();
    expect(body2.success).toBe(true);
    expect(body2.data.savedCount).toBe(1);

    // Assert: dalUpdate TIDAK boleh dipanggil lagi pada permintaan idempoten kedua
    expect(dalUpdate).toHaveBeenCalledTimes(1);
  });

  it('6. GET /api/attendance memverifikasi otorisasi canReadClass', async () => {
    const req = new NextRequest('http://localhost:3000/api/attendance?classId=1B&academicYear=2026-2027');
    const res = await GET(req);
    expect(res.status).toBe(403);
  });
});
