import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { AcademicYear } from '@/types/academic-year';
import { StudentEnrollmentHistory } from '@/types/student';
import { DalError } from './core';

const DEFAULT_ACADEMIC_YEARS: AcademicYear[] = [
  {
    id: 'AY_2024_2025',
    name: '2024/2025',
    semester: 2,
    status: 'active',
    isLocked: false,
    startDate: '2025-01-06',
    endDate: '2025-06-21',
    version: 1,
    createdAt: '2024-07-01T00:00:00.000Z',
    updatedAt: '2025-01-06T00:00:00.000Z'
  },
  {
    id: 'AY_2023_2024',
    name: '2023/2024',
    semester: 2,
    status: 'closed',
    isLocked: true,
    startDate: '2024-01-08',
    endDate: '2024-06-22',
    version: 1,
    createdAt: '2023-07-01T00:00:00.000Z',
    updatedAt: '2024-06-25T00:00:00.000Z',
    closedAt: '2024-06-25T00:00:00.000Z'
  }
];

export async function getAcademicYearsDAL(workspaceId = 'admin-kelas-3a'): Promise<AcademicYear[]> {
  const path = `workspaces/${workspaceId}/academicYearsMetadata`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snapshot = await adminDatabase.ref(path).get();
    if (snapshot.exists()) {
      const data = snapshot.val();
      return Object.values(data) as AcademicYear[];
    }
    return DEFAULT_ACADEMIC_YEARS;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal membaca tahun ajaran dari '${path}': ${err instanceof Error ? err.message : String(err)}`,
      'READ_FAILED',
      path,
      err
    );
  }
}

export async function saveAcademicYearDAL(
  year: AcademicYear,
  workspaceId = 'admin-kelas-3a'
): Promise<{ success: boolean; data?: AcademicYear; error?: string; status?: number }> {
  const path = `workspaces/${workspaceId}/academicYearsMetadata/${year.id}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const ref = adminDatabase.ref(path);
    
    // Optimistic concurrency check
    const current = await ref.get();
    if (current.exists()) {
      const existing = current.val() as AcademicYear;
      if (existing.version !== undefined && year.version !== undefined && existing.version > year.version) {
        return {
          success: false,
          error: `Konflik versi terdeteksi: Tahun ajaran telah diperbarui oleh pengguna lain (v${existing.version} vs v${year.version}).`,
          status: 409
        };
      }
    }

    const updatedYear: AcademicYear = {
      ...year,
      version: (year.version || 0) + 1,
      updatedAt: new Date().toISOString()
    };

    await ref.set(updatedYear);
    return { success: true, data: updatedYear };
  } catch (err: unknown) {
    if (err instanceof DalError) throw err;
    throw new DalError(
      `Gagal menyimpan tahun ajaran ke '${path}': ${err instanceof Error ? err.message : String(err)}`,
      'WRITE_FAILED',
      path,
      err
    );
  }
}

export async function saveStudentEnrollmentDAL(
  enrollment: StudentEnrollmentHistory,
  workspaceId = 'admin-kelas-3a'
): Promise<void> {
  const sanitizedYear = enrollment.academicYear.replace(/\//g, '_');
  const path = `workspaces/${workspaceId}/enrollmentHistory/${enrollment.studentNisn}/${sanitizedYear}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(path).set({
      ...enrollment,
      version: (enrollment.version || 0) + 1,
      updatedAt: new Date().toISOString()
    });
  } catch (err: unknown) {
    throw new DalError(
      `Gagal menyimpan riwayat enrollment ke '${path}': ${err instanceof Error ? err.message : String(err)}`,
      'WRITE_FAILED',
      path,
      err
    );
  }
}

export async function getStudentEnrollmentsDAL(
  studentNisn: string,
  workspaceId = 'admin-kelas-3a'
): Promise<StudentEnrollmentHistory[]> {
  const path = `workspaces/${workspaceId}/enrollmentHistory/${studentNisn}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snapshot = await adminDatabase.ref(path).get();
    if (snapshot.exists()) {
      return Object.values(snapshot.val()) as StudentEnrollmentHistory[];
    }
    return [];
  } catch (err: unknown) {
    throw new DalError(
      `Gagal membaca riwayat enrollment dari '${path}': ${err instanceof Error ? err.message : String(err)}`,
      'READ_FAILED',
      path,
      err
    );
  }
}
