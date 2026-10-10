import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { AcademicYear } from '@/types/academic-year';
import { StudentEnrollmentHistory } from '@/types/student';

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
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snapshot = await adminDatabase.ref(`workspaces/${workspaceId}/academicYearsMetadata`).get();
    if (snapshot.exists()) {
      const data = snapshot.val();
      return Object.values(data) as AcademicYear[];
    }
  } catch (err) {
    console.warn('[AcademicYearDAL] Firebase Admin read warning:', err);
  }
  return DEFAULT_ACADEMIC_YEARS;
}

export async function saveAcademicYearDAL(
  year: AcademicYear,
  workspaceId = 'admin-kelas-3a'
): Promise<{ success: boolean; data?: AcademicYear; error?: string; status?: number }> {
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const ref = adminDatabase.ref(`workspaces/${workspaceId}/academicYearsMetadata/${year.id}`);
    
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
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan tahun ajaran.';
    return { success: false, error: msg, status: 500 };
  }
}

export async function saveStudentEnrollmentDAL(
  enrollment: StudentEnrollmentHistory,
  workspaceId = 'admin-kelas-3a'
): Promise<void> {
  const { adminDatabase } = getFirebaseAdmin();
  const sanitizedYear = enrollment.academicYear.replace(/\//g, '_');
  const path = `workspaces/${workspaceId}/enrollmentHistory/${enrollment.studentNisn}/${sanitizedYear}`;
  await adminDatabase.ref(path).set({
    ...enrollment,
    version: (enrollment.version || 0) + 1,
    updatedAt: new Date().toISOString()
  });
}

export async function getStudentEnrollmentsDAL(
  studentNisn: string,
  workspaceId = 'admin-kelas-3a'
): Promise<StudentEnrollmentHistory[]> {
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const path = `workspaces/${workspaceId}/enrollmentHistory/${studentNisn}`;
    const snapshot = await adminDatabase.ref(path).get();
    if (snapshot.exists()) {
      return Object.values(snapshot.val()) as StudentEnrollmentHistory[];
    }
  } catch (err) {
    console.warn('[AcademicYearDAL] Failed to read enrollment history:', err);
  }
  return [];
}
