import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/students/promotions/route';
import { requireAuth } from '@/lib/auth/server-session';
import {
  getProposalsDAL,
  saveProposalDAL,
  getStudentsDAL,
  saveStudentDAL,
} from '@/lib/dal/students-dal';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { StudentPromotionProposal, Student } from '@/types/student';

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
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

describe('Student Promotions API - Safe & Idempotent approve_proposal (tests/api/student-promotions.test.ts)', () => {
  let proposalsStore: Record<string, StudentPromotionProposal> = {};
  let studentsStore: Record<string, Record<string, Student>> = {};

  beforeEach(() => {
    vi.clearAllMocks();
    proposalsStore = {};
    studentsStore = {};

    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'SUPER_UID_01',
        name: 'Kepala Sekolah',
        email: 'kepala@sekolah.id',
        role: 'superuser',
        assignedClass: '1A',
      },
    });

    vi.mocked(getProposalsDAL).mockImplementation(async () => Object.values(proposalsStore));
    vi.mocked(saveProposalDAL).mockImplementation(async (p: StudentPromotionProposal) => {
      proposalsStore[p.id] = { ...p };
      return true;
    });

    vi.mocked(getStudentsDAL).mockImplementation(async (classId: string, year: string) => {
      const key = `${classId}_${year}`;
      return { ...(studentsStore[key] || {}) };
    });

    vi.mocked(saveStudentDAL).mockImplementation(async (student: Student, year: string) => {
      const key = `${student.Kelas}_${year}`;
      studentsStore[key] = { ...(studentsStore[key] || {}), [student.NISN]: student };
      return true;
    });
  });

  it('1. Proposal berstatus approved -> approve_proposal lagi mengembalikan status 409', async () => {
    const proposalId = 'PROP_ALREADY_APPROVED';
    proposalsStore[proposalId] = {
      id: proposalId,
      fromClass: '1A',
      submittedBy: 'Guru 1A',
      submittedByUid: 'GURU_1A_UID',
      sourceAcademicYear: '2025-2026',
      targetAcademicYear: '2026-2027',
      status: 'approved',
      submittedAt: new Date().toISOString(),
      students: [
        { nisn: '1234567890', namaLengkap: 'Budi Santoso', currentClass: '1A', targetClass: '2A' }
      ]
    };

    const req = new NextRequest('http://localhost:3000/api/students/promotions', {
      method: 'POST',
      body: JSON.stringify({ action: 'approve_proposal', proposalId }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error).toContain("Proposal sudah berstatus 'approved'");
  });

  it('2. Kegagalan di tengah loop -> status tersimpan adalah processing, bukan approved', async () => {
    const proposalId = 'PROP_FAIL_MIDWAY';
    proposalsStore[proposalId] = {
      id: proposalId,
      fromClass: '1A',
      submittedBy: 'Guru 1A',
      submittedByUid: 'GURU_1A_UID',
      sourceAcademicYear: '2025-2026',
      targetAcademicYear: '2026-2027',
      status: 'pending',
      submittedAt: new Date().toISOString(),
      students: [
        { nisn: '1111111111', namaLengkap: 'Siswa Satu', currentClass: '1A', targetClass: '2A' },
        { nisn: '2222222222', namaLengkap: 'Siswa Dua', currentClass: '1A', targetClass: '2A' }
      ]
    };

    // Seed data siswa di kelas asal tahun sumber
    studentsStore['1A_2025-2026'] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa Satu', Kelas: '1A' },
      '2222222222': { ID_Siswa: 'S2', NISN: '2222222222', 'Nama Lengkap': 'Siswa Dua', Kelas: '1A' }
    };

    // Siswa pertama sukses, siswa kedua gagal melempar error saat saveStudentDAL
    let saveCount = 0;
    vi.mocked(saveStudentDAL).mockImplementation(async (student: Student, year: string) => {
      saveCount++;
      if (saveCount === 2) {
        throw new Error('Database write error pada siswa kedua');
      }
      const key = `${student.Kelas}_${year}`;
      studentsStore[key] = { ...(studentsStore[key] || {}), [student.NISN]: student };
      return true;
    });

    const req = new NextRequest('http://localhost:3000/api/students/promotions', {
      method: 'POST',
      body: JSON.stringify({ action: 'approve_proposal', proposalId }),
    });

    const res = await POST(req);
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain('Proses promosi terhenti; gunakan Lanjutkan');

    // Pastikan proposal berstatus 'processing' di database, BUKAN 'approved'
    expect(proposalsStore[proposalId].status).toBe('processing');

    // Siswa pertama sudah dipindah ke 2A_2026-2027
    expect(studentsStore['2A_2026-2027']['1111111111']).toBeDefined();
    // Siswa kedua belum tersimpan
    expect(studentsStore['2A_2026-2027']?.['2222222222']).toBeUndefined();

    // Audit STUDENT_PROMOTED tidak boleh dipanggil saat gagal
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('3. Approve ulang proposal berstatus processing menyelesaikan sisa siswa tanpa menduplikasi', async () => {
    const proposalId = 'PROP_RESUME_PROCESSING';
    proposalsStore[proposalId] = {
      id: proposalId,
      fromClass: '1A',
      submittedBy: 'Guru 1A',
      submittedByUid: 'GURU_1A_UID',
      sourceAcademicYear: '2025-2026',
      targetAcademicYear: '2026-2027',
      status: 'processing', // Sedang dalam status processing
      submittedAt: new Date().toISOString(),
      students: [
        { nisn: '1111111111', namaLengkap: 'Siswa Satu', currentClass: '1A', targetClass: '2A' },
        { nisn: '2222222222', namaLengkap: 'Siswa Dua', currentClass: '1A', targetClass: '2A' }
      ]
    };

    // Siswa satu sudah berada di 2A_2026-2027 dari run sebelumnya
    studentsStore['2A_2026-2027'] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa Satu', Kelas: '2A', version: 2 }
    };

    // Siswa di kelas asal
    studentsStore['1A_2025-2026'] = {
      '1111111111': { ID_Siswa: 'S1', NISN: '1111111111', 'Nama Lengkap': 'Siswa Satu', Kelas: '1A' },
      '2222222222': { ID_Siswa: 'S2', NISN: '2222222222', 'Nama Lengkap': 'Siswa Dua', Kelas: '1A' }
    };

    const savedStudents: Student[] = [];
    vi.mocked(saveStudentDAL).mockImplementation(async (student: Student, year: string) => {
      savedStudents.push(student);
      const key = `${student.Kelas}_${year}`;
      studentsStore[key] = { ...(studentsStore[key] || {}), [student.NISN]: student };
      return true;
    });

    const req = new NextRequest('http://localhost:3000/api/students/promotions', {
      method: 'POST',
      body: JSON.stringify({ action: 'approve_proposal', proposalId }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.data.status).toBe('approved');

    // Siswa satu dilewati (idempoten), hanya siswa dua yang dipanggil saveStudentDAL
    expect(savedStudents.length).toBe(1);
    expect(savedStudents[0].NISN).toBe('2222222222');

    // Kedua siswa kini berada di target 2A_2026-2027
    expect(studentsStore['2A_2026-2027']['1111111111'].Kelas).toBe('2A');
    expect(studentsStore['2A_2026-2027']['2222222222'].Kelas).toBe('2A');

    // Status proposal akhir menjadi approved
    expect(proposalsStore[proposalId].status).toBe('approved');

    // Audit log dipanggil karena status approved tercapai
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'STUDENT_PROMOTED',
        status: 'success',
        targetId: proposalId,
      })
    );
  });

  it('4. reject_proposal pada proposal yang berstatus approved atau processing ditolak 409', async () => {
    const proposalId = 'PROP_PROCESSED';
    proposalsStore[proposalId] = {
      id: proposalId,
      fromClass: '1A',
      submittedBy: 'Guru 1A',
      submittedByUid: 'GURU_1A_UID',
      sourceAcademicYear: '2025-2026',
      targetAcademicYear: '2026-2027',
      status: 'processing',
      submittedAt: new Date().toISOString(),
      students: []
    };

    const req = new NextRequest('http://localhost:3000/api/students/promotions', {
      method: 'POST',
      body: JSON.stringify({ action: 'reject_proposal', proposalId }),
    });

    const res = await POST(req);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error).toContain("Proposal sudah berstatus 'processing'");
  });
});
