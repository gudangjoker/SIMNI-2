import { Grade } from '@/types/grade';

/**
 * Format kunci penyimpanan nilai siswa konsisten antara DAL dan UI: ${NISN}_${tpId}.
 */
export function formatGradeKey(nisn: string, tpId: string): string {
  return `${nisn}_${tpId}`;
}

/**
 * Deduplikasi record nilai siswa (kunci: NISN + learningObjectiveId).
 * Jika ada record ganda (misal akibat inkonsistensi kunci lama di RTDB),
 * nilai yang muncul terakhir akan menang (last-write-wins).
 */
export function dedupeGrades(grades: Grade[]): Grade[] {
  const map = new Map<string, Grade>();
  for (const grade of grades) {
    if (!grade || !grade.NISN || !grade.learningObjectiveId) continue;
    const key = formatGradeKey(grade.NISN, grade.learningObjectiveId);
    map.set(key, grade);
  }
  return Array.from(map.values());
}
