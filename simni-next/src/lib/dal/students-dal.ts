import 'server-only';
import { dalGet, dalRemove, dalGetAdministrative, dalSetAdministrative, dalTransaction } from './core';
import { ClassId } from '@/types/auth';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';

export async function getStudentsDAL(classId: ClassId, academicYear: string): Promise<Record<string, Student>> {
  const data = await dalGet<Record<string, Student>>('Siswa', classId, academicYear);
  return data || {};
}

export async function saveStudentDAL(student: Student, academicYear: string): Promise<boolean> {
  const targetPath = `Siswa/${student.NISN}`;
  await dalTransaction<Student>(targetPath, student.Kelas, academicYear, (existing) => {
    if (existing && existing.version !== undefined && student.version !== undefined && existing.version > student.version) {
      throw new Error(`CONFLICT_VERSION: Data siswa ${student['Nama Lengkap']} telah diubah oleh pengguna lain (v${existing.version} vs v${student.version}).`);
    }
    return {
      ...student,
      version: (student.version || existing?.version || 0) + 1,
      updatedAt: new Date().toISOString()
    };
  });
  return true;
}

export async function deleteStudentDAL(nisn: string, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalRemove(`Siswa/${nisn}`, classId, academicYear);
}

export async function getProposalsDAL(): Promise<StudentPromotionProposal[]> {
  const rawData = await dalGetAdministrative<Record<string, StudentPromotionProposal> | StudentPromotionProposal[]>('promotions/proposals');
  if (!rawData) return [];
  if (Array.isArray(rawData)) return rawData;
  return Object.values(rawData);
}

export async function saveProposalDAL(proposal: StudentPromotionProposal): Promise<boolean> {
  return await dalSetAdministrative(`promotions/proposals/${proposal.id}`, proposal);
}

export async function getAlumniDAL(): Promise<AlumniRecord[]> {
  const rawData = await dalGetAdministrative<Record<string, AlumniRecord> | AlumniRecord[]>('alumni/records');
  if (!rawData) return [];
  if (Array.isArray(rawData)) return rawData;
  return Object.values(rawData);
}

export async function saveAlumniDAL(record: AlumniRecord): Promise<boolean> {
  return await dalSetAdministrative(`alumni/records/${record.id}`, record);
}

export async function getMutationsDAL(): Promise<StudentMutationRecord[]> {
  const rawData = await dalGetAdministrative<Record<string, StudentMutationRecord> | StudentMutationRecord[]>('mutations/records');
  if (!rawData) return [];
  if (Array.isArray(rawData)) return rawData;
  return Object.values(rawData);
}

export async function saveMutationDAL(record: StudentMutationRecord): Promise<boolean> {
  return await dalSetAdministrative(`mutations/records/${record.id}`, record);
}
