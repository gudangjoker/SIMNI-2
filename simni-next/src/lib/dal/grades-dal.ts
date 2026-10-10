import 'server-only';
import { dalGet, dalSet, dalUpdate, dalRemove } from './core';
import { ClassId } from '@/types/auth';
import { LearningObjective, Grade } from '@/types/grade';

export async function getLearningObjectivesDAL(classId: ClassId, academicYear: string): Promise<Record<string, LearningObjective>> {
  const data = await dalGet<Record<string, LearningObjective>>('Mapel_TP', classId, academicYear);
  return data || {};
}

export async function saveLearningObjectiveDAL(tp: LearningObjective, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalSet(`Mapel_TP/${tp.ID_mapel}`, tp, classId, academicYear);
}

export async function deleteLearningObjectiveDAL(tpId: string, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalRemove(`Mapel_TP/${tpId}`, classId, academicYear);
}

export async function getGradesDAL(classId: ClassId, academicYear: string): Promise<Record<string, Grade>> {
  const data = await dalGet<Record<string, Grade>>('Nilai_TP', classId, academicYear);
  return data || {};
}

export async function saveGradeDAL(grade: Grade, classId: ClassId, academicYear: string): Promise<boolean> {
  const key = `${grade.NISN}_${grade.learningObjectiveId}`;
  return await dalSet(`Nilai_TP/${key}`, grade, classId, academicYear);
}

export async function saveBatchGradesDAL(newGrades: Grade[], classId: ClassId, academicYear: string): Promise<boolean> {
  if (!newGrades || newGrades.length === 0) return true;
  const updates: Record<string, unknown> = {};
  for (const grade of newGrades) {
    const key = `${grade.NISN}_${grade.learningObjectiveId}`;
    updates[`Nilai_TP/${key}`] = grade;
  }
  return await dalUpdate(updates, classId, academicYear);
}
