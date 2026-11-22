import { describe, it, expect } from 'vitest';
import { assertSafeRtdbPath, resolveDatabasePath } from '@/lib/firebase/paths';
import { LearningObjectiveSchema, GradeSchema } from '@/lib/validations/grade-schema';
import { StudentSchema, StudentPromotionProposalSchema } from '@/lib/validations/student-schema';
import { LPSReportSchema } from '@/lib/validations/lps-schema';
import { AcademicYearSchema } from '@/lib/validations/academic-year-schema';
import { JournalEntrySchema } from '@/lib/validations/journal-schema';

describe('RTDB Path Traversal & Schema Injection Defense', () => {
  it('assertSafeRtdbPath menolak segmen .., ., karakter terlarang RTDB, dan path kosong', () => {
    expect(() => assertSafeRtdbPath('')).toThrow();
    expect(() => assertSafeRtdbPath('../accounts/users')).toThrow();
    expect(() => assertSafeRtdbPath('Catatan/../../Siswa')).toThrow();
    expect(() => assertSafeRtdbPath('Siswa/./001')).toThrow();
    expect(() => assertSafeRtdbPath('Siswa/foo$bar')).toThrow();
    expect(() => assertSafeRtdbPath('Siswa/foo#bar')).toThrow();
    expect(() => assertSafeRtdbPath('Siswa/foo[0]')).toThrow();
    expect(() => assertSafeRtdbPath('Siswa/%2e%2e/accounts')).toThrow();

    expect(assertSafeRtdbPath('Siswa/0012345678')).toBe('Siswa/0012345678');
    expect(resolveDatabasePath('Catatan/2026-11-21_0012345678', '3A', '2026-2027')).toBe(
      'workspaces/ws_kelas3a/academicYears/2026-2027/Catatan/2026-11-21_0012345678'
    );
  });

  it('Zod schemas menolak path traversal pada ID_mapel, learningObjectiveId, proposal.id, report.id, dan non-HTTPS foto', () => {
    expect(
      LearningObjectiveSchema.safeParse({
        ID_mapel: '../Nilai_TP',
        kode_tp: 'TP1',
        mapel: 'PJOK',
        semester: '1',
        deskripsi: 'Test',
      }).success
    ).toBe(false);

    expect(
      GradeSchema.safeParse({
        NISN: '0012345678',
        learningObjectiveId: '../../accounts',
        nilai: 90,
        mapel: 'PJOK',
        Kelas: '3A',
        'Nama Lengkap': 'Budi',
      }).success
    ).toBe(false);

    expect(
      StudentPromotionProposalSchema.safeParse({
        id: '../../accounts/users',
        fromClass: '3A',
        submittedBy: 'Guru',
        submittedByUid: 'uid1',
        sourceAcademicYear: '2026-2027',
        targetAcademicYear: '2027-2028',
        status: 'pending',
        submittedAt: '2026-11-21',
        students: [],
      }).success
    ).toBe(false);

    expect(
      LPSReportSchema.safeParse({
        id: '../Templates',
        period: 'lps_mid_s1',
        status: 'draft',
        gregorianDate: '2026-11-21',
        hijriDate: '1448',
        templateSnapshot: { templateVersion: 1, reportType: 'LPS', sections: [] },
        studentSnapshot: {
          ID_Siswa: 'S1',
          NISN: '0012345678',
          'Nama Lengkap': 'Budi',
          Kelas: '3A',
        },
        evaluations: {},
      }).success
    ).toBe(false);

    expect(
      StudentSchema.safeParse({
        ID_Siswa: 'S1',
        NISN: '0012345678',
        'Nama Lengkap': 'Budi',
        Kelas: '3A',
        foto: 'javascript:alert(1)',
      }).success
    ).toBe(false);

    expect(
      AcademicYearSchema.safeParse({
        id: '../../administrativeOperations/accounts',
        name: '2026/2027',
        semester: 1,
        status: 'active',
        isLocked: false,
        startDate: '2026-07-01',
        endDate: '2027-06-30',
        version: 1,
        createdAt: '2026-07-01T00:00:00.000Z',
        updatedAt: '2026-07-01T00:00:00.000Z',
      }).success
    ).toBe(false);

    expect(
      JournalEntrySchema.safeParse({
        Tanggal: '2026-11-21',
        Jam_Ke: '1',
        Mapel: 'Matematika/../../Siswa',
        Materi: 'Aljabar',
        Keterangan: '',
        Kelas: '3A',
      }).success
    ).toBe(false);
  });
});
