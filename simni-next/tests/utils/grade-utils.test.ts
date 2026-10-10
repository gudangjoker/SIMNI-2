import { describe, it, expect } from 'vitest';
import { dedupeGrades, formatGradeKey } from '@/lib/utils/grade-utils';
import { Grade } from '@/types/grade';

describe('Grade Utilities - dedupeGrades & formatGradeKey (tests/utils/grade-utils.test.ts)', () => {
  it('1. formatGradeKey menghasilkan format konsisten NISN_TPID', () => {
    const key = formatGradeKey('0011223344', 'TP_MAT_01');
    expect(key).toBe('0011223344_TP_MAT_01');
  });

  it('2. harus mempertahankan entri unik', () => {
    const grades: Grade[] = [
      { NISN: '0011223344', learningObjectiveId: 'TP_01', nilai: 85, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
      { NISN: '0011223344', learningObjectiveId: 'TP_02', nilai: 90, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
      { NISN: '0011223355', learningObjectiveId: 'TP_01', nilai: 78, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Budi' },
    ];

    const result = dedupeGrades(grades);
    expect(result).toHaveLength(3);
    expect(result).toEqual(grades);
  });

  it('3. harus menduplikasi kunci NISN + learningObjectiveId dengan aturan nilai terakhir menang', () => {
    const grades: Grade[] = [
      { NISN: '0011223344', learningObjectiveId: 'TP_01', nilai: 70, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
      { NISN: '0011223344', learningObjectiveId: 'TP_01', nilai: 95, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' }, // duplikat, nilai baru
    ];

    const result = dedupeGrades(grades);
    expect(result).toHaveLength(1);
    expect(result[0].nilai).toBe(95);
  });

  it('4. harus mengabaikan data grade yang memiliki NISN atau learningObjectiveId kosong', () => {
    const grades: Grade[] = [
      { NISN: '0011223344', learningObjectiveId: 'TP_01', nilai: 85, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
      { NISN: '', learningObjectiveId: 'TP_01', nilai: 90, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
      { NISN: '0011223344', learningObjectiveId: '', nilai: 90, mapel: 'Matematika', Kelas: '3A', 'Nama Lengkap': 'Ahmad' },
    ];

    const result = dedupeGrades(grades);
    expect(result).toHaveLength(1);
    expect(result[0].NISN).toBe('0011223344');
  });
});
