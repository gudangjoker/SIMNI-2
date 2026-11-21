import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { resolveDatabasePath, assertSafeRtdbPath } from '@/lib/firebase/paths';
import { ClassId } from '@/types/auth';

import { DalError } from './errors';
export { DalError };

export async function dalGet<T>(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<T | null> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snap = await adminDatabase.ref(physicalPath).get();
    if (snap.exists()) {
      return snap.val() as T;
    }
    return null;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal membaca data dari path '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'READ_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalSet<T>(
  logicalPath: string,
  value: T,
  classId: ClassId,
  academicYear: string
): Promise<boolean> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).set(value);
    return true;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal menyimpan data ke path '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'WRITE_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalUpdate(
  logicalUpdates: Record<string, unknown>,
  classId: ClassId,
  academicYear: string
): Promise<boolean> {
  const physicalUpdates: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(logicalUpdates)) {
    const physicalKey = resolveDatabasePath(key, classId, academicYear);
    physicalUpdates[physicalKey] = val;
  }

  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref().update(physicalUpdates);
    return true;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal melakukan batch update: ${err instanceof Error ? err.message : String(err)}`,
      'UPDATE_FAILED',
      Object.keys(physicalUpdates).join(','),
      err
    );
  }
}

export async function dalRemove(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<boolean> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).remove();
    return true;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal menghapus data pada path '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'DELETE_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalGetAdministrative<T>(path: string): Promise<T | null> {
  const safeSubpath = assertSafeRtdbPath(path);
  const physicalPath = `administrativeOperations/${safeSubpath}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snap = await adminDatabase.ref(physicalPath).get();
    if (snap.exists()) {
      return snap.val() as T;
    }
    return null;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal membaca data administratif '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'ADMIN_READ_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalSetAdministrative<T>(path: string, value: T): Promise<boolean> {
  const safeSubpath = assertSafeRtdbPath(path);
  const physicalPath = `administrativeOperations/${safeSubpath}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).set(value);
    return true;
  } catch (err: unknown) {
    throw new DalError(
      `Gagal menyimpan data administratif ke path '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'ADMIN_WRITE_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalTransaction<T>(
  logicalPath: string,
  classId: ClassId,
  academicYear: string,
  updater: (currentData: T | null) => T | undefined
): Promise<T> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const result = await adminDatabase.ref(physicalPath).transaction((current) => {
      return updater(current as T | null);
    });
    if (!result.committed) {
      throw new Error('Transaksi dibatalkan (uncommitted transaction).');
    }
    return result.snapshot.val() as T;
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('CONFLICT_VERSION')) {
      throw err;
    }
    throw new DalError(
      `Transaksi database gagal pada '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'TRANSACTION_FAILED',
      physicalPath,
      err
    );
  }
}

export async function dalTransactionAdministrative<T>(
  path: string,
  updater: (currentData: T | null) => T | undefined
): Promise<T> {
  const safeSubpath = assertSafeRtdbPath(path);
  const physicalPath = `administrativeOperations/${safeSubpath}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const result = await adminDatabase.ref(physicalPath).transaction((current) => {
      return updater(current as T | null);
    });
    if (!result.committed) {
      throw new Error('Transaksi administratif dibatalkan (uncommitted transaction).');
    }
    return result.snapshot.val() as T;
  } catch (err: unknown) {
    throw new DalError(
      `Transaksi administratif gagal pada '${physicalPath}': ${err instanceof Error ? err.message : String(err)}`,
      'ADMIN_TRANSACTION_FAILED',
      physicalPath,
      err
    );
  }
}
