import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import {
  dalTransaction,
  dalTransactionAdministrative,
  DalError
} from '@/lib/dal/core';
import { resolveDatabasePath } from '@/lib/firebase/paths';
import {
  getStudentsDAL,
  saveStudentDAL,
  deleteStudentDAL,
  getProposalsDAL,
  saveProposalDAL,
  getAlumniDAL,
  saveAlumniDAL,
  getMutationsDAL,
  saveMutationDAL
} from '@/lib/dal/students-dal';
import {
  getLearningObjectivesDAL,
  saveLearningObjectiveDAL,
  deleteLearningObjectiveDAL,
  getGradesDAL,
  saveGradeDAL,
  saveBatchGradesDAL
} from '@/lib/dal/grades-dal';
import {
  getJournalEntriesDAL,
  saveJournalEntryDAL,
  getScheduleDAL,
  saveScheduleDAL
} from '@/lib/dal/journal-dal';
import {
  getLPSTemplatesDAL,
  saveLPSTemplateDAL,
  getLPSReportsDAL,
  saveLPSReportDAL
} from '@/lib/dal/lps-dal';
import {
  getNotesDAL,
  saveNoteDAL,
  deleteNoteDAL
} from '@/lib/dal/notes-dal';
import {
  getSchoolSettingsDAL,
  saveSchoolSettingsDAL
} from '@/lib/dal/settings-dal';
import {
  getAccountsDAL,
  saveAccountsDAL,
  updateUserAssignmentDAL
} from '@/lib/dal/accounts-dal';
import {
  getAcademicYearsDAL,
  saveAcademicYearDAL,
  saveStudentEnrollmentDAL,
  getStudentEnrollmentsDAL
} from '@/lib/dal/academic-year-dal';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord, StudentEnrollmentHistory } from '@/types/student';
import { LearningObjective, Grade } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { LPSTemplate, LPSReport } from '@/types/lps';
import { Note } from '@/types/note';
import { SchoolSettings } from '@/types/settings';
import { UserSession } from '@/types/auth';
import { AcademicYear } from '@/types/academic-year';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

function getByPath(root: Record<string, unknown>, path: string): unknown {
  const parts = path.split('/').filter(Boolean);
  let curr: unknown = root;
  for (const p of parts) {
    if (curr == null || typeof curr !== 'object') return null;
    curr = (curr as Record<string, unknown>)[p];
  }
  return curr ?? null;
}

function setByPath(root: Record<string, unknown>, path: string, val: unknown): void {
  const parts = path.split('/').filter(Boolean);
  let curr: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!curr[p] || typeof curr[p] !== 'object') {
      curr[p] = {};
    }
    curr = curr[p] as Record<string, unknown>;
  }
  if (parts.length > 0) {
    curr[parts[parts.length - 1]] = val;
  }
}

function deleteByPath(root: Record<string, unknown>, path: string): void {
  const parts = path.split('/').filter(Boolean);
  let curr: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!curr[p] || typeof curr[p] !== 'object') return;
    curr = curr[p] as Record<string, unknown>;
  }
  if (parts.length > 0 && curr) {
    delete curr[parts[parts.length - 1]];
  }
}

describe('DAL Domain Modules Unit Tests', () => {
  let dbStore: Record<string, unknown>;
  let mockRef: (path: string) => {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let mockAdminDatabase: { ref: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    dbStore = {};

    mockRef = (path: string) => ({
      get: vi.fn().mockImplementation(async () => {
        const val = getByPath(dbStore, path);
        return {
          exists: () => val !== null && val !== undefined,
          val: () => val,
        };
      }),
      set: vi.fn().mockImplementation(async (val: unknown) => {
        setByPath(dbStore, path, val);
        return undefined;
      }),
      update: vi.fn().mockImplementation(async (updates: Record<string, unknown>) => {
        for (const [subKey, subVal] of Object.entries(updates)) {
          setByPath(dbStore, `${path}/${subKey}`, subVal);
        }
        return undefined;
      }),
      remove: vi.fn().mockImplementation(async () => {
        deleteByPath(dbStore, path);
        return undefined;
      }),
      transaction: vi.fn().mockImplementation(async (updater: (curr: unknown) => unknown) => {
        const current = getByPath(dbStore, path);
        const next = updater(current);
        if (next === undefined) {
          return { committed: false, snapshot: { val: () => current } };
        }
        setByPath(dbStore, path, next);
        return { committed: true, snapshot: { val: () => next } };
      }),
    });

    mockAdminDatabase = {
      ref: vi.fn().mockImplementation((path: string) => mockRef(path)),
    };

    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: mockAdminDatabase,
      adminAuth: {},
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
  });

  describe('Core Transactions', () => {
    it('dalTransaction berhasil memodifikasi data dan mengembalikan snapshot', async () => {
      const res = await dalTransaction<{ count: number }>(
        'counter',
        '3A',
        '2026-2027',
        (curr) => ({ count: (curr?.count || 0) + 1 })
      );
      expect(res.count).toBe(1);
    });

    it('dalTransaction melempar DalError jika transaksi uncommitted', async () => {
      const refInstance = mockRef('academicYears/2026-2027/classes/3A/counter');
      refInstance.transaction.mockResolvedValueOnce({ committed: false });
      mockAdminDatabase.ref.mockReturnValueOnce(refInstance);

      await expect(
        dalTransaction('counter', '3A', '2026-2027', () => undefined)
      ).rejects.toThrow(DalError);
    });

    it('dalTransaction meneruskan CONFLICT_VERSION error tanpa membungkus ulang', async () => {
      await expect(
        dalTransaction('counter', '3A', '2026-2027', () => {
          throw new Error('CONFLICT_VERSION: Data telah diubah pengguna lain');
        })
      ).rejects.toThrow('CONFLICT_VERSION');
    });

    it('dalTransactionAdministrative melempar DalError jika uncommitted', async () => {
      const refInstance = mockRef('administrativeOperations/adminCounter');
      refInstance.transaction.mockResolvedValueOnce({ committed: false });
      mockAdminDatabase.ref.mockReturnValueOnce(refInstance);

      await expect(
        dalTransactionAdministrative('adminCounter', () => undefined)
      ).rejects.toThrow(DalError);
    });
  });

  describe('Students DAL', () => {
    it('getStudentsDAL mengembalikan record siswa atau empty object', async () => {
      const empty = await getStudentsDAL('3A', '2026-2027');
      expect(empty).toEqual({});

      setByPath(dbStore, resolveDatabasePath('Siswa', '3A', '2026-2027'), {
        '1234567890': { NISN: '1234567890', 'Nama Lengkap': 'Budi', Kelas: '3A' }
      });

      const students = await getStudentsDAL('3A', '2026-2027');
      expect(students['1234567890']['Nama Lengkap']).toBe('Budi');
    });

    it('saveStudentDAL menyimpan siswa dengan auto-increment versi', async () => {
      const student: Student = {
        ID_Siswa: 'S1',
        NISN: '1234567890',
        'Nama Lengkap': 'Budi Santoso',
        Kelas: '3A',
        version: 1
      };

      await saveStudentDAL(student, '2026-2027');
      const saved = getByPath(dbStore, resolveDatabasePath('Siswa/1234567890', '3A', '2026-2027')) as Student;
      expect(saved.version).toBe(2);
      expect(saved.updatedAt).toBeDefined();

      // Konflik versi
      const staleStudent: Student = { ...student, version: 1 };
      await expect(saveStudentDAL(staleStudent, '2026-2027')).rejects.toThrow('CONFLICT_VERSION');
    });

    it('deleteStudentDAL menghapus siswa', async () => {
      setByPath(dbStore, resolveDatabasePath('Siswa/1234567890', '3A', '2026-2027'), { NISN: '1234567890' });
      const ok = await deleteStudentDAL('1234567890', '3A', '2026-2027');
      expect(ok).toBe(true);
      expect(getByPath(dbStore, resolveDatabasePath('Siswa/1234567890', '3A', '2026-2027'))).toBeNull();
    });

    it('getProposalsDAL dan saveProposalDAL', async () => {
      expect(await getProposalsDAL()).toEqual([]);
      const prop: StudentPromotionProposal = {
        id: 'P1',
        fromClass: '3A',
        proposalType: 'promotion',
        submittedBy: 'USR1',
        submittedByUid: 'uid1',
        sourceAcademicYear: '2026-2027',
        targetAcademicYear: '2027-2028',
        status: 'pending',
        submittedAt: '2026-03-01T00:00:00.000Z',
        students: [{ nisn: '123', namaLengkap: 'Budi', currentClass: '3A', targetClass: '4A' }]
      };
      await saveProposalDAL(prop);
      expect(await getProposalsDAL()).toEqual([prop]);

      // Array format fallback
      setByPath(dbStore, 'administrativeOperations/promotions/proposals', [prop]);
      expect(await getProposalsDAL()).toEqual([prop]);
    });

    it('getAlumniDAL dan saveAlumniDAL', async () => {
      expect(await getAlumniDAL()).toEqual([]);
      const alum: AlumniRecord = {
        id: 'A1',
        nisn: '123',
        namaLengkap: 'Alumni 1',
        kelasTerakhir: '6A',
        tahunLulus: '2025-2026',
        tanggalLulus: '2025-06-01',
        diprosesOleh: 'USR1'
      };
      await saveAlumniDAL(alum);
      expect(await getAlumniDAL()).toEqual([alum]);

      // Array format fallback
      setByPath(dbStore, 'administrativeOperations/alumni/records', [alum]);
      expect(await getAlumniDAL()).toEqual([alum]);
    });

    it('getMutationsDAL dan saveMutationDAL', async () => {
      expect(await getMutationsDAL()).toEqual([]);
      const mut: StudentMutationRecord = {
        id: 'M1',
        nisn: '123',
        namaLengkap: 'Siswa Mutasi',
        kelasAsal: '3A',
        tahunAjaran: '2026-2027',
        alasan: 'Pindah Domisili',
        sekolahTujuan: 'SDN 1',
        tanggalMutasi: '2026-01-01',
        dicatatOleh: 'USR1',
        tipe: 'mutasi_keluar'
      };
      await saveMutationDAL(mut);
      expect(await getMutationsDAL()).toEqual([mut]);

      // Array format fallback
      setByPath(dbStore, 'administrativeOperations/mutations/records', [mut]);
      expect(await getMutationsDAL()).toEqual([mut]);
    });
  });

  describe('Grades DAL', () => {
    it('learning objectives DAL CRUD', async () => {
      expect(await getLearningObjectivesDAL('3A', '2026-2027')).toEqual({});

      const tp: LearningObjective = {
        ID_mapel: 'MAT_1',
        kode_tp: 'TP_01',
        mapel: 'Matematika',
        semester: '1',
        deskripsi: 'Berhitung'
      };
      await saveLearningObjectiveDAL(tp, '3A', '2026-2027');
      const loaded = await getLearningObjectivesDAL('3A', '2026-2027');
      expect(loaded['MAT_1']).toBeDefined();

      await deleteLearningObjectiveDAL('MAT_1', '3A', '2026-2027');
      expect(await getLearningObjectivesDAL('3A', '2026-2027')).toEqual({});
    });

    it('grades DAL save, get, and batch save', async () => {
      expect(await getGradesDAL('3A', '2026-2027')).toEqual({});

      const grade: Grade = {
        NISN: '1234567890',
        learningObjectiveId: 'MAT_1',
        nilai: 85,
        mapel: 'Matematika',
        Kelas: '3A',
        'Nama Lengkap': 'Budi Santoso'
      };
      await saveGradeDAL(grade, '3A', '2026-2027');
      const loaded = await getGradesDAL('3A', '2026-2027');
      expect(loaded['1234567890_MAT_1']).toEqual(grade);

      // saveBatchGradesDAL dengan empty array
      expect(await saveBatchGradesDAL([], '3A', '2026-2027')).toBe(true);

      // saveBatchGradesDAL dengan data
      const grade2: Grade = {
        NISN: '9876543210',
        learningObjectiveId: 'MAT_1',
        nilai: 90,
        mapel: 'Matematika',
        Kelas: '3A',
        'Nama Lengkap': 'Ani'
      };
      await saveBatchGradesDAL([grade2], '3A', '2026-2027');
    });
  });

  describe('Journal DAL', () => {
    it('getJournalEntriesDAL & saveJournalEntryDAL', async () => {
      expect(await getJournalEntriesDAL('3A', '2026-2027')).toEqual({});

      const entry: JournalEntry = {
        Tanggal: '2026-03-01',
        Jam_Ke: '1',
        Mapel: 'PAI',
        Kelas: '3A',
        Materi: 'Tajwid',
        Keterangan: 'Refleksi materi tajwid'
      };
      await saveJournalEntryDAL(entry, '2026-2027');
      const data = await getJournalEntriesDAL('3A', '2026-2027');
      expect(data['2026-03-01_1_PAI']).toEqual(entry);
    });

    it('getScheduleDAL & saveScheduleDAL', async () => {
      expect(await getScheduleDAL('3A', '2026-2027')).toEqual({});

      const schedule: Record<string, ScheduleSlot> = {
        'senin_1': { Hari: 'Senin', Jam_Ke: '1', Mapel: 'Tematik', Kelas: '3A' }
      };
      await saveScheduleDAL(schedule, '3A', '2026-2027');
      expect(await getScheduleDAL('3A', '2026-2027')).toEqual(schedule);
    });
  });

  describe('LPS DAL', () => {
    it('getLPSTemplatesDAL & saveLPSTemplateDAL', async () => {
      expect(await getLPSTemplatesDAL('3A', '2026-2027')).toEqual({});

      const tmpl: LPSTemplate = {
        reportType: 'LPS',
        templateVersion: 1,
        sections: []
      };
      await saveLPSTemplateDAL(tmpl, '3A', '2026-2027');
      const loaded = await getLPSTemplatesDAL('3A', '2026-2027');
      expect(loaded['LPS_v1']).toEqual(tmpl);
    });

    it('getLPSReportsDAL & saveLPSReportDAL', async () => {
      expect(await getLPSReportsDAL('3A', '2026-2027')).toEqual({});

      const rep: LPSReport = {
        id: 'REP_1',
        period: 'lps_mid_s1',
        status: 'draft',
        gregorianDate: '2026-03-01',
        hijriDate: '1447-09-12',
        templateSnapshot: { reportType: 'LPS', templateVersion: 1, sections: [] },
        studentSnapshot: {
          ID_Siswa: 'S1',
          NISN: '1234567890',
          'Nama Lengkap': 'Budi',
          Kelas: '3A'
        },
        evaluations: {}
      };
      await saveLPSReportDAL(rep, '3A', '2026-2027');
      const loaded = await getLPSReportsDAL('3A', '2026-2027');
      expect(loaded['REP_1']).toEqual(rep);
    });
  });

  describe('Notes DAL', () => {
    it('getNotesDAL, saveNoteDAL, & deleteNoteDAL', async () => {
      expect(await getNotesDAL('3A', '2026-2027')).toEqual({});

      const note: Note = {
        Tanggal: '2026-03-01',
        NISN: '1234567890',
        Kelas: '3A',
        'Nama Lengkap': 'Budi',
        Catatan: 'Catatan'
      };
      await saveNoteDAL(note, '2026-2027');
      const loaded = await getNotesDAL('3A', '2026-2027');
      expect(loaded['2026-03-01_1234567890']).toEqual(note);

      await deleteNoteDAL('2026-03-01_1234567890', '3A', '2026-2027');
      expect(await getNotesDAL('3A', '2026-2027')).toEqual({});
    });
  });

  describe('Settings DAL', () => {
    it('getSchoolSettingsDAL mengembalikan default settings jika kosong', async () => {
      const def = await getSchoolSettingsDAL('3A', '2026-2027');
      expect(def.nama_sekolah).toBe('SDIT Bina Muda Cicalengka');
    });

    it('saveSchoolSettingsDAL menyimpan dan membaca pengaturan sekolah', async () => {
      const custom: SchoolSettings = {
        nama_aplikasi: 'SIMNI',
        tahun_pelajaran: '2026-2027',
        nama_yayasan: 'Bina Muda',
        nama_sekolah: 'SDIT Percontohan',
        status_akreditasi: 'A',
        kota: 'Bandung',
        nomor_izin: '123'
      };
      await saveSchoolSettingsDAL(custom, '3A', '2026-2027');
      const loaded = await getSchoolSettingsDAL('3A', '2026-2027');
      expect(loaded.nama_sekolah).toBe('SDIT Percontohan');
    });
  });

  describe('Accounts DAL', () => {
    it('getAccountsDAL mengembalikan PRESET_ACCOUNTS jika database kosong', async () => {
      const accounts = await getAccountsDAL();
      expect(accounts.length).toBeGreaterThan(0);
      expect(accounts[0].uid).toBeDefined();
    });

    it('saveAccountsDAL dan updateUserAssignmentDAL', async () => {
      const sampleAccs: UserSession[] = [
        { uid: 'u1', name: 'Guru 1', email: 'u1@test.com', assignedClass: '1A', role: 'guru_kelas' },
        { uid: 'u2', name: 'Guru 2', email: 'u2@test.com', assignedClass: '2A', role: 'guru_mapel' },
      ];
      await saveAccountsDAL(sampleAccs);
      const loaded = await getAccountsDAL();
      expect(loaded).toEqual(sampleAccs);

      await updateUserAssignmentDAL('u1', '3A', 'PAI');
      const updated = await getAccountsDAL();
      const u1 = updated.find((a) => a.uid === 'u1');
      expect(u1?.assignedClass).toBe('3A');
      expect(u1?.subject).toBe('PAI');
    });
  });

  describe('Academic Year DAL', () => {
    it('getAcademicYearsDAL membaca tahun ajaran atau fallback default', async () => {
      const years = await getAcademicYearsDAL('test-ws');
      expect(years.length).toBeGreaterThan(0);

      const customYears: AcademicYear[] = [
        {
          id: 'AY_2026_2027',
          name: '2026/2027',
          semester: 1,
          status: 'active',
          isLocked: false,
          startDate: '2026-07-01',
          endDate: '2027-06-30',
          version: 1,
          createdAt: '2026-07-01T00:00:00.000Z',
          updatedAt: '2026-07-01T00:00:00.000Z'
        }
      ];
      setByPath(dbStore, 'workspaces/test-ws/academicYearsMetadata', { AY_2026_2027: customYears[0] });
      const loaded = await getAcademicYearsDAL('test-ws');
      expect(loaded[0].id).toBe('AY_2026_2027');
    });

    it('saveAcademicYearDAL menyimpan dengan versioning dan mendeteksi konflik versi', async () => {
      const y: AcademicYear = {
        id: 'AY1',
        name: '2026/2027',
        semester: 1,
        status: 'active',
        isLocked: false,
        startDate: '2026-07-01',
        endDate: '2027-06-30',
        version: 1,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z'
      };
      const saveRes = await saveAcademicYearDAL(y, 'test-ws');
      expect(saveRes.success).toBe(true);
      expect(saveRes.data?.version).toBe(2);

      // Konflik versi
      const conflictRes = await saveAcademicYearDAL({ ...y, version: 1 }, 'test-ws');
      expect(conflictRes.success).toBe(false);
      expect(conflictRes.status).toBe(409);
    });

    it('saveStudentEnrollmentDAL & getStudentEnrollmentsDAL', async () => {
      expect(await getStudentEnrollmentsDAL('123', 'test-ws')).toEqual([]);

      const enroll: StudentEnrollmentHistory = {
        enrollmentId: 'ENR_123_2026_2027',
        studentNisn: '123',
        studentName: 'Budi',
        academicYear: '2026/2027',
        classId: '3A',
        enrolledAt: '2026-07-01T00:00:00.000Z',
        status: 'aktif',
        version: 1
      };
      await saveStudentEnrollmentDAL(enroll, 'test-ws');

      const records = await getStudentEnrollmentsDAL('123', 'test-ws');
      expect(records.length).toBe(1);
      expect(records[0].studentNisn).toBe('123');
    });
  });
});
