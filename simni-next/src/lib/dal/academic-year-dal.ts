import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { assertSafeRtdbPath } from '@/lib/firebase/paths';
import { AcademicYear } from '@/types/academic-year';
import { StudentEnrollmentHistory } from '@/types/student';
import { DalError } from './core';

const DEFAULT_ACADEMIC_YEARS: AcademicYear[] = [
  {
    id: 'AY_2026_2027',
    name: '2026/2027',
    semester: 1,
    status: 'active',
    isLocked: false,
    startDate: '2026-07-13',
    endDate: '2027-06-25',
    version: 1,
    createdAt: '2026-07-01T00:00:00.000Z',
    updatedAt: '2026-07-01T00:00:00.000Z'
  },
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

const lockedAcademicYearsCache = new Map<string, boolean>();

export function normalizeAcademicYearKey(yearNameOrId: string): string {
  const match = yearNameOrId.trim().match(/(\d{4})[\/_-](\d{4})/);
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  return yearNameOrId.trim().replace(/[\/_]/g, '-');
}

export function markAcademicYearLockedInMemory(yearNameOrId: string, locked: boolean): void {
  if (!yearNameOrId) return;
  lockedAcademicYearsCache.set(normalizeAcademicYearKey(yearNameOrId), locked);
  lockedAcademicYearsCache.set(yearNameOrId.trim(), locked);
}

export async function isAcademicYearLocked(
  academicYear: string,
  workspaceId = 'ws_admin'
): Promise<boolean> {
  if (!academicYear) return false;
  const normKey = normalizeAcademicYearKey(academicYear);

  const cacheKey = lockedAcademicYearsCache.has(normKey) ? normKey : academicYear.trim();
  const cachedLocked = lockedAcademicYearsCache.has(cacheKey)
    ? Boolean(lockedAcademicYearsCache.get(cacheKey))
    : undefined;

  let shouldQueryRtdb = false;
  let adminDatabase: ReturnType<typeof getFirebaseAdmin>['adminDatabase'] | undefined;
  try {
    const admin = getFirebaseAdmin();
    adminDatabase = admin.adminDatabase;
    shouldQueryRtdb =
      Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY) ||
      Boolean(adminDatabase?.ref && 'mock' in (adminDatabase.ref as object));
  } catch (err) {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      throw new DalError(
        `Gagal membaca status kunci tahun ajaran '${academicYear}': ${err instanceof Error ? err.message : String(err)}`,
        'READ_FAILED',
        `workspaces/${workspaceId}/academicYearsMetadata`,
        err
      );
    }
  }

  if (shouldQueryRtdb && adminDatabase && typeof adminDatabase.ref === 'function') {
    const metadataPath = `workspaces/${workspaceId}/academicYearsMetadata`;
    try {
      const ref = adminDatabase.ref(metadataPath);
      if (ref && typeof ref.get === 'function') {
        const snap = await ref.get();
        if (snap && typeof snap.exists === 'function' && snap.exists()) {
          const val = snap.val();
          if (val && typeof val === 'object') {
            for (const item of Object.values(val) as Partial<AcademicYear>[]) {
              if (item && (typeof item.name === 'string' || typeof item.id === 'string')) {
                const locked = Boolean(
                  item.isLocked === true || item.status === 'closed' || item.status === 'archived'
                );
                if (item.name && normalizeAcademicYearKey(item.name) === normKey) {
                  return locked;
                }
                if (item.id && normalizeAcademicYearKey(item.id) === normKey) {
                  return locked;
                }
              }
            }
          }
        }
      }
    } catch (err) {
      throw new DalError(
        `Gagal membaca status kunci tahun ajaran '${academicYear}': ${err instanceof Error ? err.message : String(err)}`,
        'READ_FAILED',
        metadataPath,
        err
      );
    }
  }

  if (cachedLocked !== undefined) {
    return cachedLocked;
  }

  const defaultMatch = DEFAULT_ACADEMIC_YEARS.find(
    (y) => normalizeAcademicYearKey(y.name) === normKey || normalizeAcademicYearKey(y.id) === normKey
  );
  if (defaultMatch) {
    return Boolean(
      defaultMatch.isLocked === true ||
        defaultMatch.status === 'closed' ||
        defaultMatch.status === 'archived'
    );
  }

  return false;
}

export async function assertWritableAcademicYear(
  academicYear: string,
  role?: string,
  workspaceId = 'ws_admin'
): Promise<void> {
  if (role === 'superuser') {
    return;
  }
  const locked = await isAcademicYearLocked(academicYear, workspaceId);
  if (locked) {
    throw new Error(`Tahun ajaran ${academicYear} telah dikunci/ditutup.`);
  }
}

export async function getAcademicYearsDAL(workspaceId = 'ws_admin'): Promise<AcademicYear[]> {
  const path = `workspaces/${workspaceId}/academicYearsMetadata`;
  try {
    assertSafeRtdbPath(path);
    const { adminDatabase } = getFirebaseAdmin();
    const snapshot = await adminDatabase.ref(path).get();
    if (snapshot.exists()) {
      const data = snapshot.val();
      const years = Object.values(data) as AcademicYear[];
      for (const y of years) {
        if (y && (y.name || y.id)) {
          const locked = Boolean(y.isLocked === true || y.status === 'closed' || y.status === 'archived');
          if (y.name) markAcademicYearLockedInMemory(y.name, locked);
          if (y.id) markAcademicYearLockedInMemory(y.id, locked);
        }
      }
      return years;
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
  workspaceId = 'ws_admin'
): Promise<{ success: boolean; data?: AcademicYear; error?: string; status?: number }> {
  const path = `workspaces/${workspaceId}/academicYearsMetadata/${year.id}`;
  try {
    assertSafeRtdbPath(path);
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
    const locked = Boolean(
      updatedYear.isLocked === true ||
        updatedYear.status === 'closed' ||
        updatedYear.status === 'archived'
    );
    markAcademicYearLockedInMemory(updatedYear.name, locked);
    markAcademicYearLockedInMemory(updatedYear.id, locked);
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
  workspaceId = 'ws_admin'
): Promise<void> {
  const sanitizedYear = enrollment.academicYear.replace(/\//g, '_');
  const path = `workspaces/${workspaceId}/enrollmentHistory/${enrollment.studentNisn}/${sanitizedYear}`;
  try {
    assertSafeRtdbPath(path);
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
  workspaceId = 'ws_admin'
): Promise<StudentEnrollmentHistory[]> {
  const path = `workspaces/${workspaceId}/enrollmentHistory/${studentNisn}`;
  try {
    assertSafeRtdbPath(path);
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
