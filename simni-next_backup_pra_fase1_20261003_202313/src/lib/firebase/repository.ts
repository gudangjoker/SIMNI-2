import { ref, get, set, update, remove, runTransaction } from 'firebase/database';
import { getFirebaseClient } from './client';
import { resolveDatabasePath } from './paths';
import { ClassId } from '@/types/auth';
import { mutationQueue } from '@/lib/sync/mutation-queue';

function replicateToBackend<T>(logicalPath: string, value: T, classId: ClassId, academicYear: string) {
  if (typeof window === 'undefined') return;

  try {
    if (logicalPath === 'Pengaturan/Identitas') {
      mutationQueue.enqueue('/api/settings', 'POST', { settings: value, classId, academicYear });
    } else if (logicalPath === 'Nilai_TP' && typeof value === 'object' && value !== null) {
      mutationQueue.enqueue('/api/grades', 'POST', { 
        action: 'batch_grades', 
        grades: Object.values(value), 
        classId, 
        academicYear 
      });
    } else if (logicalPath === 'Catatan' && typeof value === 'object' && value !== null) {
      const list = Object.values(value);
      const lastNote = list[list.length - 1];
      if (lastNote) {
        mutationQueue.enqueue('/api/notes', 'POST', { action: 'save_note', note: lastNote, academicYear });
      }
    } else if (logicalPath === 'Jurnal' && typeof value === 'object' && value !== null) {
      const list = Object.values(value);
      const lastEntry = list[list.length - 1];
      if (lastEntry) {
        mutationQueue.enqueue('/api/journal', 'POST', { action: 'save_entry', entry: lastEntry, academicYear });
      }
    } else if (logicalPath === 'Jadwal') {
      mutationQueue.enqueue('/api/journal', 'POST', { action: 'save_schedule', schedule: value, classId, academicYear });
    } else if (logicalPath === 'Siswa' && typeof value === 'object' && value !== null) {
      const list = Object.values(value);
      const lastStudent = list[list.length - 1] as Record<string, unknown> | undefined;
      if (lastStudent && lastStudent.NISN) {
        mutationQueue.enqueue('/api/students', 'POST', { student: lastStudent, academicYear });
      }
    }
  } catch (syncErr) {
    console.warn('[Repository] Backend replication queue warning:', syncErr);
  }
}

const IS_MOCK = process.env.NEXT_PUBLIC_MOCK_DATABASE === 'true';

export interface RepositoryResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

// Helper untuk sandbox storage lokal
function getMockStorage<T>(path: string): T | undefined {
  if (typeof window === 'undefined') return undefined;
  const raw = localStorage.getItem(`SIMNI_MOCK_${path}`);
  return raw ? JSON.parse(raw) : undefined;
}

function setMockStorage<T>(path: string, val: T): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(`SIMNI_MOCK_${path}`, JSON.stringify(val));
}

function removeMockStorage(path: string): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(`SIMNI_MOCK_${path}`);
}

export async function dbGet<T>(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<T>> {
  if (IS_MOCK) {
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    const val = getMockStorage<T>(physicalPath) ?? getMockStorage<T>(logicalPath);
    return { success: true, data: val };
  }

  try {
    const { database } = getFirebaseClient();
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    const dbRef = ref(database, physicalPath);
    const snapshot = await get(dbRef);

    if (snapshot.exists()) {
      return { success: true, data: snapshot.val() as T };
    }
    return { success: true, data: undefined };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal membaca data dari database.';
    return { success: false, error: message };
  }
}

export async function dbSet<T>(
  logicalPath: string,
  value: T,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<T>> {
  replicateToBackend(logicalPath, value, classId, academicYear);

  if (IS_MOCK) {
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    setMockStorage(physicalPath, value);
    return { success: true, data: value };
  }

  try {
    const { database } = getFirebaseClient();
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    const dbRef = ref(database, physicalPath);
    await set(dbRef, value);
    return { success: true, data: value };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal menyimpan data ke database.';
    return { success: false, error: message };
  }
}

export async function dbUpdate(
  logicalUpdates: Record<string, unknown>,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<void>> {
  if (IS_MOCK) {
    for (const [key, val] of Object.entries(logicalUpdates)) {
      const physicalKey = resolveDatabasePath(key, classId, academicYear);
      if (val === null) removeMockStorage(physicalKey);
      else setMockStorage(physicalKey, val);
    }
    return { success: true };
  }

  try {
    const { database } = getFirebaseClient();
    const physicalUpdates: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(logicalUpdates)) {
      const physicalKey = resolveDatabasePath(key, classId, academicYear);
      physicalUpdates[physicalKey] = val;
    }

    await update(ref(database), physicalUpdates);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal memperbarui data batch.';
    return { success: false, error: message };
  }
}

export async function dbRemove(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<void>> {
  if (IS_MOCK) {
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    removeMockStorage(physicalPath);
    return { success: true };
  }

  try {
    const { database } = getFirebaseClient();
    const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
    const dbRef = ref(database, physicalPath);
    await remove(dbRef);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal menghapus data dari database.';
    return { success: false, error: message };
  }
}

export async function dbCompareRecords<T extends Record<string, unknown>>(
  logicalRoot: string,
  changes: Partial<T>,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<T>> {
  if (IS_MOCK) {
    const physicalPath = resolveDatabasePath(logicalRoot, classId, academicYear);
    const current = (getMockStorage<T>(physicalPath) || getMockStorage<T>(logicalRoot) || {}) as T;
    const merged = { ...current, ...changes };
    setMockStorage(physicalPath, merged);
    return { success: true, data: merged };
  }

  try {
    const { database } = getFirebaseClient();
    const physicalPath = resolveDatabasePath(logicalRoot, classId, academicYear);
    const dbRef = ref(database, physicalPath);

    const txResult = await runTransaction(dbRef, (currentData) => {
      const base = (currentData || {}) as T;
      return { ...base, ...changes };
    });

    if (txResult.committed) {
      return { success: true, data: txResult.snapshot.val() as T };
    }
    return { success: false, error: 'Transaksi dibatalkan karena bentrok versi data.' };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Gagal mengeksekusi atomic compare update.';
    return { success: false, error: message };
  }
}
