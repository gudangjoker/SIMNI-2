import 'server-only';
import { dalGet, dalSet } from './core';
import { ClassId } from '@/types/auth';
import { LearningObjective, Grade } from '@/types/grade';

export async function getLearningObjectivesDAL(classId: ClassId, academicYear: string): Promise<Record<string, LearningObjective>> {
  const data = await dalGet<Record<string, LearningObjective>>('Mapel_TP', classId, academicYear);
  return data || {};
}

export async function saveLearningObjectiveDAL(tp: LearningObjective, classId: ClassId, academicYear: string): Promise<boolean> {
  const objectives = await getLearningObjectivesDAL(classId, academicYear);
  objectives[tp.ID_mapel] = tp;
  return await dalSet('Mapel_TP', objectives, classId, academicYear);
}

export async function deleteLearningObjectiveDAL(tpId: string, classId: ClassId, academicYear: string): Promise<boolean> {
  const objectives = await getLearningObjectivesDAL(classId, academicYear);
  delete objectives[tpId];
  return await dalSet('Mapel_TP', objectives, classId, academicYear);
}

export async function getGradesDAL(classId: ClassId, academicYear: string): Promise<Record<string, Grade>> {
  const data = await dalGet<Record<string, Grade>>('Nilai_TP', classId, academicYear);
  return data || {};
}

export async function saveGradeDAL(grade: Grade, classId: ClassId, academicYear: string): Promise<boolean> {
  const grades = await getGradesDAL(classId, academicYear);
  const key = `${grade.NISN}_${grade.learningObjectiveId}`;
  grades[key] = grade;
  return await dalSet('Nilai_TP', grades, classId, academicYear);
}

export async function saveBatchGradesDAL(newGrades: Grade[], classId: ClassId, academicYear: string): Promise<boolean> {
  const grades = await getGradesDAL(classId, academicYear);
  for (const grade of newGrades) {
    const key = `${grade.NISN}_${grade.learningObjectiveId}`;
    grades[key] = grade;
  }
  return await dalSet('Nilai_TP', grades, classId, academicYear);
}
