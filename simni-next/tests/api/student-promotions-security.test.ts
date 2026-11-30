import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/students/promotions/route';
import { requireAuth } from '@/lib/auth/server-session';
import {
  getMutationsDAL,
  saveMutationDAL,
  getStudentsDAL,
  saveStudentDAL,
  deleteStudentDAL,
  getAlumniDAL,
} from '@/lib/dal/students-dal';
import { Student, StudentMutationRecord, AlumniRecord } from '@/types/student';

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
}));

vi.mock('@/lib/dal/students-dal', () => ({
  getProposalsDAL: vi.fn(),
  saveProposalDAL: vi.fn(),
  getAlumniDAL: vi.fn(),
  saveAlumniDAL: vi.fn(),
  getMutationsDAL: vi.fn(),
  saveMutationDAL: vi.fn(),
  getStudentsDAL: vi.fn(),
  saveStudentDAL: vi.fn(),
  deleteStudentDAL: vi.fn(),
}));

vi.mock('@/lib/dal/academic-year-dal', () => ({
  saveStudentEnrollmentDAL: vi.fn().mockResolvedValue(true),
  assertWritableAcademicYear: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(() => ({
    adminDatabase: {
      ref: () => ({ remove: vi.fn().mockResolvedValue(undefined) }),
    },
  })),
}));

const YEAR = '2025-2026';

function postPromotions(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/students/promotions', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

function guruKelas(assignedClass: '1A' | '6B') {
  return {
    session: {
      uid: `GURU_${assignedClass}`,
      name: `Guru ${assignedClass}`,
      email: `guru.${assignedClass}@sekolah.id`,
      role: 'guru_kelas' as const,
      assignedClass,
    },
  };
}

describe('Promotions API - Boundary direct_transfer & restore_mutation (tests/api/student-promotions-security.test.ts)', () => {
  let studentsStore: Record<string, Record<string, Student>> = {};
  let mutationsStore: StudentMutationRecord[] = [];
  let alumniStore: AlumniRecord[] = [];

  beforeEach(() => {
    studentsStore = {};
    mutationsStore = [];
    alumniStore = [];

    vi.mocked(getStudentsDAL).mockImplementation(async (classId: string, year: string) => {
      const key = `${classId}_${year}`;
      return { ...(studentsStore[key] || {}) };
    });
    vi.mocked(saveStudentDAL).mockImplementation(async (student: Student, year: string) => {
      const key = `${student.Kelas}_${year}`;
      studentsStore[key] = { ...(studentsStore[key] || {}), [student.NISN]: student };
      return true;
    });
    vi.mocked(deleteStudentDAL).mockImplementation(async (nisn: string, classId: string, year: string) => {
      const key = `${classId}_${year}`;
      if (studentsStore[key]) delete studentsStore[key][nisn];
      return true;
    });
    vi.mocked(getMutationsDAL).mockImplementation(async () => mutationsStore.map((m) => ({ ...m })));
    vi.mocked(saveMutationDAL).mockImplementation(async () => true);
    vi.mocked(getAlumniDAL).mockImplementation(async () => alumniStore.map((a) => ({ ...a })));
  });

  it('1. direct_transfer: nisn tidak ada di fromClass + student milik kelas lain ditolak 404 tanpa menimpa data', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    studentsStore[`6B_${YEAR}`] = {
      '6666666666': {
        ID_Siswa: 'S6B',
        NISN: '6666666666',
        'Nama Lengkap': 'Siswa 6B',
        Kelas: '6B',
      },
    };

    const res = await POST(
      postPromotions({
        action: 'direct_transfer',
        nisn: '1111111111',
        fromClass: '1A',
        targetClass: '6B',
        academicYear: YEAR,
        student: {
          ID_Siswa: 'S6B',
          NISN: '6666666666',
          'Nama Lengkap': 'Siswa 6B',
          Kelas: '6B',
        },
      })
    );

    expect(res.status).toBe(404);
    expect(saveStudentDAL).not.toHaveBeenCalled();
    expect(deleteStudentDAL).not.toHaveBeenCalled();
    expect(studentsStore[`6B_${YEAR}`]['6666666666']['Nama Lengkap']).toBe('Siswa 6B');
  });

  it('2. direct_transfer: NISN sudah ada di targetClass ditolak 409', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    studentsStore[`1A_${YEAR}`] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa 1A', Kelas: '1A' },
    };
    studentsStore[`2A_${YEAR}`] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa 2A', Kelas: '2A' },
    };

    const res = await POST(
      postPromotions({
        action: 'direct_transfer',
        nisn: '1111111111',
        fromClass: '1A',
        targetClass: '2A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(409);
    expect(saveStudentDAL).not.toHaveBeenCalled();
    expect(studentsStore[`2A_${YEAR}`]['1111111111']['Nama Lengkap']).toBe('Siswa 2A');
  });

  it('3. Alur sah: guru 1A memindahkan siswanya sendiri ke 2A (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    studentsStore[`1A_${YEAR}`] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa 1A', Kelas: '1A' },
    };

    const res = await POST(
      postPromotions({
        action: 'direct_transfer',
        nisn: '1111111111',
        fromClass: '1A',
        targetClass: '2A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(200);
    expect(studentsStore[`2A_${YEAR}`]['1111111111'].Kelas).toBe('2A');
    expect(studentsStore[`1A_${YEAR}`]?.['1111111111']).toBeUndefined();
  });

  it('4. restore_mutation: guru 1A tidak boleh memulihkan ke kelas 6B (403)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    mutationsStore = [
      {
        id: 'MUT_6B',
        nisn: '6666666666',
        namaLengkap: 'Siswa 6B',
        kelasAsal: '6B',
        tahunAjaran: YEAR,
        alasan: 'Pindah',
        tanggalMutasi: '2026-01-05',
        dicatatOleh: 'Guru 6B',
        tipe: 'mutasi_keluar',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_mutation',
        mutationId: 'MUT_6B',
        nisn: '6666666666',
        targetClass: '6B',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(403);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('4b. restore_mutation: catatan kelas lain dengan targetClass sendiri dibalas 404 yang sama seperti tidak ditemukan', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    mutationsStore = [
      {
        id: 'MUT_6B',
        nisn: '6666666666',
        namaLengkap: 'Siswa 6B',
        kelasAsal: '6B',
        tahunAjaran: YEAR,
        alasan: 'Pindah',
        tanggalMutasi: '2026-01-05',
        dicatatOleh: 'Guru 6B',
        tipe: 'mutasi_keluar',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_mutation',
        mutationId: 'MUT_6B',
        nisn: '6666666666',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(404);
    const data = await res.json();
    expect(data.error).toBe('Catatan mutasi MUT_6B untuk NISN 6666666666 tidak ditemukan.');
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('5. restore_mutation: mutationId yang tidak cocok dengan nisn ditolak 404 tanpa penulisan', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    mutationsStore = [
      {
        id: 'MUT_OTHER',
        nisn: '9999999999',
        namaLengkap: 'Siswa Lain',
        kelasAsal: '1A',
        tahunAjaran: YEAR,
        alasan: 'Pindah',
        tanggalMutasi: '2026-01-05',
        dicatatOleh: 'Guru 1A',
        tipe: 'mutasi_keluar',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_mutation',
        mutationId: 'MUT_OTHER',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(404);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('6. restore_mutation: student.NISN berbeda dengan nisn ditolak 400', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    mutationsStore = [
      {
        id: 'MUT_1A',
        nisn: '1111111111',
        namaLengkap: 'Siswa 1A',
        kelasAsal: '1A',
        tahunAjaran: YEAR,
        alasan: 'Pindah',
        tanggalMutasi: '2026-01-05',
        dicatatOleh: 'Guru 1A',
        tipe: 'mutasi_keluar',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_mutation',
        mutationId: 'MUT_1A',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
        student: {
          ID_Siswa: 'S9',
          NISN: '9999999999',
          'Nama Lengkap': 'Siswa Lain',
          Kelas: '1A',
        },
      })
    );

    expect(res.status).toBe(400);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('7. Alur sah: guru 1A memulihkan siswanya sendiri dari catatan mutasi (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue(guruKelas('1A') as never);
    mutationsStore = [
      {
        id: 'MUT_1A',
        nisn: '1111111111',
        namaLengkap: 'Siswa 1A',
        kelasAsal: '1A',
        tahunAjaran: YEAR,
        alasan: 'Pindah',
        tanggalMutasi: '2026-01-05',
        dicatatOleh: 'Guru 1A',
        tipe: 'mutasi_keluar',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_mutation',
        mutationId: 'MUT_1A',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(200);
    expect(studentsStore[`1A_${YEAR}`]['1111111111'].status).toBe('aktif');
  });

  it('8. restore_alumni: alumniId cocok tetapi nisn berbeda ditolak 404 tanpa penulisan', async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'OP_UID',
        name: 'Operator',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
      },
    } as never);
    alumniStore = [
      {
        id: 'ALU_6666666666',
        nisn: '6666666666',
        namaLengkap: 'Alumni 6B',
        kelasTerakhir: '6B',
        tahunLulus: YEAR,
        tanggalLulus: '2026-06-30',
        diprosesOleh: 'Superuser',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_alumni',
        alumniId: 'ALU_6666666666',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(404);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('9. restore_alumni: tanpa ID dan nisn tidak ada di direktori ditolak 404 tanpa penulisan', async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'OP_UID',
        name: 'Operator',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
      },
    } as never);

    const res = await POST(
      postPromotions({
        action: 'restore_alumni',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(404);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('10. restore_alumni: student.NISN berbeda dengan nisn ditolak 400', async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'OP_UID',
        name: 'Operator',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
      },
    } as never);
    alumniStore = [
      {
        id: 'ALU_1111111111',
        nisn: '1111111111',
        namaLengkap: 'Alumni 1A',
        kelasTerakhir: '1A',
        tahunLulus: YEAR,
        tanggalLulus: '2026-06-30',
        diprosesOleh: 'Superuser',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_alumni',
        alumniId: 'ALU_1111111111',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
        student: {
          ID_Siswa: 'S9',
          NISN: '9999999999',
          'Nama Lengkap': 'Siswa Lain',
          Kelas: '1A',
        },
      })
    );

    expect(res.status).toBe(400);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('11. restore_alumni: NISN sudah ada di targetClass ditolak 409', async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'OP_UID',
        name: 'Operator',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
      },
    } as never);
    alumniStore = [
      {
        id: 'ALU_1111111111',
        nisn: '1111111111',
        namaLengkap: 'Alumni 1A',
        kelasTerakhir: '1A',
        tahunLulus: YEAR,
        tanggalLulus: '2026-06-30',
        diprosesOleh: 'Superuser',
      },
    ];
    studentsStore[`1A_${YEAR}`] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa 1A', Kelas: '1A' },
    };

    const res = await POST(
      postPromotions({
        action: 'restore_alumni',
        alumniId: 'ALU_1111111111',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(409);
    expect(saveStudentDAL).not.toHaveBeenCalled();
  });

  it('12. Alur sah: restore_alumni dengan alumniId yang cocok berhasil (200)', async () => {
    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'OP_UID',
        name: 'Operator',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
      },
    } as never);
    alumniStore = [
      {
        id: 'ALU_1111111111',
        nisn: '1111111111',
        namaLengkap: 'Alumni 1A',
        kelasTerakhir: '1A',
        tahunLulus: YEAR,
        tanggalLulus: '2026-06-30',
        diprosesOleh: 'Superuser',
      },
    ];

    const res = await POST(
      postPromotions({
        action: 'restore_alumni',
        alumniId: 'ALU_1111111111',
        nisn: '1111111111',
        targetClass: '1A',
        academicYear: YEAR,
      })
    );

    expect(res.status).toBe(200);
    expect(studentsStore[`1A_${YEAR}`]['1111111111']['Nama Lengkap']).toBe('Alumni 1A');
  });
});
