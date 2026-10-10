import 'server-only';
import { dalGet, dalSet, dalRemove, dalGetAdministrative, dalSetAdministrative } from './core';
import { ClassId } from '@/types/auth';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';

export async function getStudentsDAL(classId: ClassId, academicYear: string): Promise<Record<string, Student>> {
  const data = await dalGet<Record<string, Student>>('Siswa', classId, academicYear);
  return data || {};
}

export async function saveStudentDAL(student: Student, academicYear: string): Promise<boolean> {
  const students = await getStudentsDAL(student.Kelas, academicYear);
  const existing = students[student.NISN];
  if (existing && existing.version !== undefined && student.version !== undefined && existing.version > student.version) {
    throw new Error(`CONFLICT_VERSION: Data siswa ${student['Nama Lengkap']} telah diubah oleh pengguna lain (v${existing.version} vs v${student.version}).`);
  }
  const nextStudent: Student = {
    ...student,
    version: (student.version || 0) + 1,
    updatedAt: new Date().toISOString()
  };
  students[student.NISN] = nextStudent;
  return await dalSet('Siswa', students, student.Kelas, academicYear);
}

export async function deleteStudentDAL(nisn: string, classId: ClassId, academicYear: string): Promise<boolean> {
  const students = await getStudentsDAL(classId, academicYear);
  delete students[nisn];
  return await dalSet('Siswa', students, classId, academicYear);
}

export async function getProposalsDAL(): Promise<StudentPromotionProposal[]> {
  const data = await dalGetAdministrative<StudentPromotionProposal[]>('promotions/proposals');
  return data || [];
}

export async function saveProposalDAL(proposal: StudentPromotionProposal): Promise<boolean> {
  const proposals = await getProposalsDAL();
  const existingIdx = proposals.findIndex(p => p.id === proposal.id);
  if (existingIdx >= 0) {
    proposals[existingIdx] = proposal;
  } else {
    proposals.push(proposal);
  }
  return await dalSetAdministrative('promotions/proposals', proposals);
}

export async function getAlumniDAL(): Promise<AlumniRecord[]> {
  const data = await dalGetAdministrative<AlumniRecord[]>('alumni/records');
  return data || [];
}

export async function saveAlumniDAL(record: AlumniRecord): Promise<boolean> {
  const alumni = await getAlumniDAL();
  alumni.push(record);
  return await dalSetAdministrative('alumni/records', alumni);
}

export async function getMutationsDAL(): Promise<StudentMutationRecord[]> {
  const data = await dalGetAdministrative<StudentMutationRecord[]>('mutations/records');
  return data || [];
}

export async function saveMutationDAL(record: StudentMutationRecord): Promise<boolean> {
  const mutations = await getMutationsDAL();
  mutations.push(record);
  return await dalSetAdministrative('mutations/records', mutations);
}
