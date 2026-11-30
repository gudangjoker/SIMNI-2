import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as attendancePOST } from '@/app/api/attendance/route';
import { POST as gradesPOST } from '@/app/api/grades/route';
import { POST as notesPOST } from '@/app/api/notes/route';
import { POST as studentsPOST, DELETE as studentsDELETE } from '@/app/api/students/route';
import { POST as lpsPOST } from '@/app/api/lps/route';
import { POST as documentsPOST } from '@/app/api/documents/route';
import { POST as settingsPOST } from '@/app/api/settings/route';
import { POST as promotionsPOST } from '@/app/api/students/promotions/route';
import { requireAuth } from '@/lib/auth/server-session';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { getStudentsDAL, getMutationsDAL } from '@/lib/dal/students-dal';
import { getLearningObjectivesDAL } from '@/lib/dal/grades-dal';
import { dalSet, dalRemove, dalUpdate, DalError } from '@/lib/dal/core';

const LOCKED_YEAR = '2023-2024';
const ACTIVE_YEAR = '2026-2027';
const NISN = '0011223344';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: () => ({
    adminDatabase: { ref: vi.fn() },
    adminAuth: {},
    adminApp: {},
  }),
}));

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
  invalidateAccountsCache: vi.fn(),
}));

vi.mock('@/lib/dal/academic-year-dal', () => ({
  assertWritableAcademicYear: vi.fn(async (year: string, role?: string) => {
    if (role === 'superuser') return;
    if (year === '2023-2024') {
      throw new Error(`Tahun ajaran ${year} telah dikunci/ditutup.`);
    }
  }),
  saveStudentEnrollmentDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/core', () => ({
  dalGet: vi.fn().mockResolvedValue({}),
  dalSet: vi.fn().mockResolvedValue(true),
  dalUpdate: vi.fn().mockResolvedValue(true),
  dalRemove: vi.fn().mockResolvedValue(true),
  dalTransactionAdministrative: vi.fn().mockResolvedValue(undefined),
  DalError: class DalError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'DalError';
    }
  },
}));

vi.mock('@/lib/dal/students-dal', () => ({
  getStudentsDAL: vi.fn(),
  saveStudentDAL: vi.fn().mockResolvedValue(true),
  deleteStudentDAL: vi.fn().mockResolvedValue(true),
  getProposalsDAL: vi.fn().mockResolvedValue([]),
  saveProposalDAL: vi.fn().mockResolvedValue(undefined),
  getAlumniDAL: vi.fn().mockResolvedValue([]),
  saveAlumniDAL: vi.fn().mockResolvedValue(undefined),
  getMutationsDAL: vi.fn().mockResolvedValue([]),
  saveMutationDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/grades-dal', () => ({
  getLearningObjectivesDAL: vi.fn().mockResolvedValue({}),
  saveLearningObjectiveDAL: vi.fn().mockResolvedValue(undefined),
  deleteLearningObjectiveDAL: vi.fn().mockResolvedValue(undefined),
  getGradesDAL: vi.fn().mockResolvedValue({}),
  saveGradeDAL: vi.fn().mockResolvedValue(undefined),
  saveBatchGradesDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/notes-dal', () => ({
  getNotesDAL: vi.fn().mockResolvedValue({}),
  saveNoteDAL: vi.fn().mockResolvedValue(undefined),
  deleteNoteDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/lps-dal', () => ({
  getLPSTemplatesDAL: vi.fn().mockResolvedValue({}),
  saveLPSTemplateDAL: vi.fn().mockResolvedValue(undefined),
  getLPSReportsDAL: vi.fn().mockResolvedValue({}),
  saveLPSReportDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/dal/settings-dal', () => ({
  getSchoolSettingsDAL: vi.fn().mockResolvedValue({}),
  saveSchoolSettingsDAL: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

type Role = 'guru_kelas' | 'operator';

interface LockCase {
  name: string;
  handler: (req: NextRequest) => Promise<Response>;
  method: 'POST' | 'DELETE';
  build: (year: string) => unknown;
  roles: Role[];
}

const student = {
  ID_Siswa: 'SISWA_001',
  NISN,
  'Nama Lengkap': 'Ahmad Fauzi',
  Kelas: '1A',
} as const;

const grade = {
  NISN,
  learningObjectiveId: 'TP_MAT_1',
  nilai: 85,
  mapel: 'Matematika',
  Kelas: '1A',
  'Nama Lengkap': 'Ahmad Fauzi',
};

const lpsTemplate = { templateVersion: 1, reportType: 'LPS', sections: [] };

const cases: LockCase[] = [
  {
    name: 'attendance POST',
    handler: attendancePOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({
      classId: '1A',
      academicYear: year,
      records: [
        { Tanggal: '2026-10-06', NISN, 'Nama Lengkap': 'Ahmad Fauzi', Status: 'Hadir', Kelas: '1A' },
      ],
    }),
  },
  {
    name: 'grades save_objective',
    handler: gradesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({
      action: 'save_objective',
      objective: {
        ID_mapel: 'TP_MAT_1',
        kode_tp: 'TP-1',
        mapel: 'Matematika',
        semester: '1',
        deskripsi: 'Deskripsi TP',
      },
      classId: '1A',
      academicYear: year,
    }),
  },
  {
    name: 'grades delete_objective',
    handler: gradesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({ action: 'delete_objective', classId: '1A', academicYear: year, tpId: 'TP_MAT_1' }),
  },
  {
    name: 'grades save_grade',
    handler: gradesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({ action: 'save_grade', grade, classId: '1A', academicYear: year }),
  },
  {
    name: 'grades batch_grades',
    handler: gradesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({ action: 'batch_grades', grades: [grade], classId: '1A', academicYear: year }),
  },
  {
    name: 'notes save_note',
    handler: notesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({
      action: 'save_note',
      note: {
        Tanggal: '2026-10-06',
        NISN,
        'Nama Lengkap': 'Ahmad Fauzi',
        Catatan: 'Catatan wali kelas',
        Kelas: '1A',
      },
      academicYear: year,
    }),
  },
  {
    name: 'notes delete_note',
    handler: notesPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({ action: 'delete_note', classId: '1A', noteKey: 'NOTE_001', academicYear: year }),
  },
  {
    name: 'students POST',
    handler: studentsPOST,
    method: 'POST',
    roles: ['guru_kelas', 'operator'],
    build: (year) => ({ student, academicYear: year }),
  },
  {
    name: 'students DELETE',
    handler: studentsDELETE,
    method: 'DELETE',
    roles: ['guru_kelas', 'operator'],
    build: (year) => ({ nisn: NISN, classId: '1A', academicYear: year }),
  },
  {
    name: 'lps save_template',
    handler: lpsPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({ action: 'save_template', template: lpsTemplate, classId: '1A', academicYear: year }),
  },
  {
    name: 'lps save_report',
    handler: lpsPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({
      action: 'save_report',
      report: {
        id: 'LPS_001',
        period: 'lps_mid_s1',
        status: 'draft',
        gregorianDate: '2026-10-06',
        hijriDate: '1448-04-24',
        templateSnapshot: lpsTemplate,
        studentSnapshot: student,
        evaluations: {},
      },
      classId: '1A',
      academicYear: year,
    }),
  },
  {
    name: 'documents save',
    handler: documentsPOST,
    method: 'POST',
    roles: ['operator'],
    build: (year) => ({
      action: 'save',
      document: {
        ID_dokumen: 'DOC_001',
        Nama: 'Modul Matematika',
        Kategori: 'Modul Ajar',
        Deskripsi: 'Modul ajar kelas 1A',
        url_file: 'https://res.cloudinary.com/simni/raw/upload/v1/modul.pdf',
        public_id: 'simni/doc_001',
        bytes: 51200,
      },
      classId: '1A',
      academicYear: year,
    }),
  },
  {
    name: 'documents delete',
    handler: documentsPOST,
    method: 'POST',
    roles: ['operator'],
    build: (year) => ({ action: 'delete', id: 'DOC_001', classId: '1A', academicYear: year }),
  },
  {
    name: 'settings simpan pengaturan',
    handler: settingsPOST,
    method: 'POST',
    roles: ['guru_kelas', 'operator'],
    build: (year) => ({
      settings: {
        nama_aplikasi: 'SIMNI PRO',
        tahun_pelajaran: '2026-2027',
        nama_yayasan: 'Yayasan Pendidikan',
        nama_sekolah: 'SD Islam Terpadu',
        status_akreditasi: 'A',
        kota: 'Bandung',
        nomor_izin: '421.2/001',
      },
      classId: '1A',
      academicYear: year,
    }),
  },
  {
    name: 'settings restore_class_backup',
    handler: settingsPOST,
    method: 'POST',
    roles: ['guru_kelas'],
    build: (year) => ({
      action: 'restore_class_backup',
      classId: '1A',
      academicYear: year,
      payload: { data: { students: {} } },
    }),
  },
  {
    name: 'promotions mutate_student',
    handler: promotionsPOST,
    method: 'POST',
    roles: ['guru_kelas', 'operator'],
    build: (year) => ({
      action: 'mutate_student',
      record: {
        id: 'MUT_001',
        nisn: NISN,
        namaLengkap: 'Ahmad Fauzi',
        kelasAsal: '1A',
        tahunAjaran: year,
        alasan: 'Pindah domisili',
        tanggalMutasi: '2026-10-06',
        dicatatOleh: 'Wali Kelas 1A',
        tipe: 'mutasi_keluar',
      },
    }),
  },
];

function buildRequest(spec: LockCase, year: string): NextRequest {
  return new NextRequest('http://localhost:3000/api/test', {
    method: spec.method,
    body: JSON.stringify(spec.build(year)),
  });
}

describe('Kunci tahun ajaran pada seluruh route penulisan (tests/api/academic-year-lock.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(getStudentsDAL).mockResolvedValue({ [NISN]: student });
    vi.mocked(getMutationsDAL).mockResolvedValue([]);
    vi.mocked(getLearningObjectivesDAL).mockResolvedValue({});
    vi.mocked(dalSet).mockResolvedValue(true);
    vi.mocked(dalUpdate).mockResolvedValue(true);
    vi.mocked(dalRemove).mockResolvedValue(true);
  });

  for (const spec of cases) {
    for (const role of spec.roles) {
      it(`${spec.name} — ${role} ditolak 403 pada tahun terkunci ${LOCKED_YEAR}`, async () => {
        vi.mocked(requireAuth).mockResolvedValue({
          session: {
            uid: `${role.toUpperCase()}_UID`,
            name: role === 'operator' ? 'Operator Sekolah' : 'Wali Kelas 1A',
            email: `${role}@sekolah.id`,
            role,
            assignedClass: '1A',
          },
        });

        const res = await spec.handler(buildRequest(spec, LOCKED_YEAR));
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.success).toBe(false);
        expect(body.error).toContain('dikunci');
        expect(assertWritableAcademicYear).toHaveBeenCalledWith(LOCKED_YEAR, role);
        expect(dalSet).not.toHaveBeenCalled();
        expect(dalUpdate).not.toHaveBeenCalled();
        expect(dalRemove).not.toHaveBeenCalled();
      });

      it(`${spec.name} — ${role} tetap bisa menulis pada tahun aktif ${ACTIVE_YEAR}`, async () => {
        vi.mocked(requireAuth).mockResolvedValue({
          session: {
            uid: `${role.toUpperCase()}_UID`,
            name: role === 'operator' ? 'Operator Sekolah' : 'Wali Kelas 1A',
            email: `${role}@sekolah.id`,
            role,
            assignedClass: '1A',
          },
        });

        const res = await spec.handler(buildRequest(spec, ACTIVE_YEAR));
        const body = await res.json();
        expect(res.status).toBe(200);
        expect(body.success).toBe(true);
        expect(assertWritableAcademicYear).toHaveBeenCalledWith(ACTIVE_YEAR, role);
      });

      it(`${spec.name} — ${role} dibalas 503 dan tidak menulis saat pembacaan kunci gagal`, async () => {
        vi.mocked(requireAuth).mockResolvedValue({
          session: {
            uid: `${role.toUpperCase()}_UID`,
            name: role === 'operator' ? 'Operator Sekolah' : 'Wali Kelas 1A',
            email: `${role}@sekolah.id`,
            role,
            assignedClass: '1A',
          },
        });
        vi.mocked(assertWritableAcademicYear).mockRejectedValueOnce(
          new DalError('Gagal membaca status kunci tahun ajaran', 'READ_FAILED', 'workspaces/ws_admin/academicYearsMetadata')
        );

        const res = await spec.handler(buildRequest(spec, ACTIVE_YEAR));
        expect(res.status).toBe(503);
        const body = await res.json();
        expect(body.success).toBe(false);
        expect(body.error).toContain('Penyimpanan sementara tidak tersedia');
        expect(dalSet).not.toHaveBeenCalled();
        expect(dalUpdate).not.toHaveBeenCalled();
        expect(dalRemove).not.toHaveBeenCalled();
      });
    }
  }
});
