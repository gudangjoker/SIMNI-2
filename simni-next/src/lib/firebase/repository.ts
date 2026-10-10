import { ref, get } from 'firebase/database';
import { getFirebaseClient } from './client';
import { resolveDatabasePath } from './paths';
import { ClassId } from '@/types/auth';
import { mutationQueue } from '@/lib/sync/mutation-queue';

/**
 * L5.1 TABEL PEMETAAN ENDPOINT
 * Memetakan penulisan klien ke endpoint server yang diaudit.
 */
export const REPOSITORY_ENDPOINT_MAPPING = {
  Siswa: {
    create: { endpoint: '/api/students', method: 'POST' },
    delete: { endpoint: '/api/students', method: 'DELETE' }
  },
  Mapel_TP: {
    create: { endpoint: '/api/grades', method: 'POST', action: 'save_objective' },
    delete: { endpoint: '/api/grades', method: 'POST', action: 'delete_objective' }
  },
  Nilai_TP: {
    batch: { endpoint: '/api/grades', method: 'POST', action: 'batch_grades' }
  },
  Jurnal: {
    create: { endpoint: '/api/journal', method: 'POST', action: 'save_entry' },
    delete: { endpoint: '/api/journal', method: 'POST', action: 'delete_entry' }
  },
  Jadwal: {
    create: { endpoint: '/api/journal', method: 'POST', action: 'save_slot' }
  },
  Catatan: {
    create: { endpoint: '/api/notes', method: 'POST', action: 'save_note' },
    delete: { endpoint: '/api/notes', method: 'POST', action: 'delete_note' }
  },
  'Pengaturan/Identitas': {
    create: { endpoint: '/api/settings', method: 'POST' }
  },
  Presensi: {
    batch: { endpoint: '/api/attendance', method: 'POST' }
  },
  Dokumen: {
    create: { endpoint: '/api/documents', method: 'POST', action: 'save' },
    delete: { endpoint: '/api/documents', method: 'POST', action: 'delete' }
  }
} as const;

export interface RepositoryResult<T> {
  success: boolean;
  pending?: boolean;
  data?: T;
  error?: string;
}

export async function dbGet<T>(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<T>> {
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
  const [collection, key] = logicalPath.split('/');

  if (collection === 'Siswa' && key) {
    const res = await mutationQueue.submit('/api/students', 'POST', {
      student: value,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Mapel_TP' && key) {
    const res = await mutationQueue.submit('/api/grades', 'POST', {
      action: 'save_objective',
      objective: value,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Jurnal' && key) {
    const res = await mutationQueue.submit('/api/journal', 'POST', {
      action: 'save_entry',
      entry: value,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Jadwal' && key) {
    const res = await mutationQueue.submit('/api/journal', 'POST', {
      action: 'save_slot',
      key,
      slot: value,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Catatan' && key) {
    const res = await mutationQueue.submit('/api/notes', 'POST', {
      action: 'save_note',
      note: value,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Pengaturan' && key === 'Identitas') {
    const res = await mutationQueue.submit('/api/settings', 'POST', {
      settings: value,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Dokumen' && key) {
    const res = await mutationQueue.submit('/api/documents', 'POST', {
      action: 'save',
      document: value,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true, data: value };
    if (res.status === 'pending') return { success: true, pending: true, data: value };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  return {
    success: false,
    error: `Operasi tulis tidak didukung: ${logicalPath}`
  };
}

export async function dbUpdate(
  logicalUpdates: Record<string, unknown>,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<void>> {
  // Kelompokkan kunci per koleksi:
  const presensiRecords: unknown[] = [];
  const gradeRecords: unknown[] = [];
  const siswaDeletes: string[] = [];
  const unhandledKeys: string[] = [];

  for (const [pathKey, val] of Object.entries(logicalUpdates)) {
    const [collection, subKey] = pathKey.split('/');
    if (collection === 'Presensi') {
      if (val && typeof val === 'object') {
        presensiRecords.push(val);
      }
    } else if (collection === 'Nilai_TP') {
      if (val && typeof val === 'object') {
        gradeRecords.push(val);
      }
    } else if (collection === 'Siswa' && val === null && subKey) {
      siswaDeletes.push(subKey);
    } else {
      unhandledKeys.push(pathKey);
    }
  }

  if (unhandledKeys.length > 0) {
    return {
      success: false,
      error: `Operasi update tidak didukung: ${unhandledKeys.join(', ')}`
    };
  }

  let hasPending = false;

  // 1. 'Presensi/*' -> /api/attendance (maks 200 record per batch)
  if (presensiRecords.length > 0) {
    const CHUNK_SIZE = 200;
    for (let i = 0; i < presensiRecords.length; i += CHUNK_SIZE) {
      const chunk = presensiRecords.slice(i, i + CHUNK_SIZE);
      const res = await mutationQueue.submit('/api/attendance', 'POST', {
        classId,
        academicYear,
        records: chunk
      });
      if (res.status === 'rejected') {
        return { success: false, error: res.error || 'Gagal menyimpan presensi.' };
      }
      if (res.status === 'pending') {
        hasPending = true;
      }
    }
  }

  // 2. 'Nilai_TP/*' -> batch_grades (maks 500 per batch)
  if (gradeRecords.length > 0) {
    const CHUNK_SIZE = 500;
    for (let i = 0; i < gradeRecords.length; i += CHUNK_SIZE) {
      const chunk = gradeRecords.slice(i, i + CHUNK_SIZE);
      const res = await mutationQueue.submit('/api/grades', 'POST', {
        action: 'batch_grades',
        grades: chunk,
        classId,
        academicYear
      });
      if (res.status === 'rejected') {
        return { success: false, error: res.error || 'Gagal menyimpan nilai.' };
      }
      if (res.status === 'pending') {
        hasPending = true;
      }
    }
  }

  // 3. 'Siswa/*' null -> satu DELETE per NISN berurutan
  for (const nisn of siswaDeletes) {
    const res = await mutationQueue.submit('/api/students', 'DELETE', {
      nisn,
      classId,
      academicYear
    });
    if (res.status === 'rejected') {
      return { success: false, error: res.error || `Gagal menghapus siswa NISN ${nisn}.` };
    }
    if (res.status === 'pending') {
      hasPending = true;
    }
  }

  return hasPending ? { success: true, pending: true } : { success: true };
}

export async function dbRemove(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<RepositoryResult<void>> {
  const [collection, key] = logicalPath.split('/');

  if (collection === 'Siswa' && key) {
    const res = await mutationQueue.submit('/api/students', 'DELETE', {
      nisn: key,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true };
    if (res.status === 'pending') return { success: true, pending: true };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Mapel_TP' && key) {
    const res = await mutationQueue.submit('/api/grades', 'POST', {
      action: 'delete_objective',
      tpId: key,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true };
    if (res.status === 'pending') return { success: true, pending: true };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Jurnal' && key) {
    const res = await mutationQueue.submit('/api/journal', 'POST', {
      action: 'delete_entry',
      id: key,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true };
    if (res.status === 'pending') return { success: true, pending: true };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Catatan' && key) {
    const res = await mutationQueue.submit('/api/notes', 'POST', {
      action: 'delete_note',
      noteKey: key,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true };
    if (res.status === 'pending') return { success: true, pending: true };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  if (collection === 'Dokumen' && key) {
    const res = await mutationQueue.submit('/api/documents', 'POST', {
      action: 'delete',
      id: key,
      classId,
      academicYear
    });
    if (res.status === 'saved') return { success: true };
    if (res.status === 'pending') return { success: true, pending: true };
    return { success: false, error: res.error || 'Operasi ditolak oleh server.' };
  }

  return {
    success: false,
    error: `Operasi tulis tidak didukung: ${logicalPath}`
  };
}

export async function dbCompareRecords<T extends Record<string, unknown>>(): Promise<RepositoryResult<T>> {
  return { success: false, error: 'dbCompareRecords tidak didukung tanpa client write.' };
}
