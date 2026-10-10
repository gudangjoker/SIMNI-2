import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { resolveDatabasePath } from '@/lib/firebase/paths';
import { ClassId } from '@/types/auth';

const serverMemoryStore: Record<string, unknown> = {};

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
    return (serverMemoryStore[physicalPath] as T) ?? null;
  } catch (err) {
    console.warn(`[DAL] Read fallback on ${physicalPath}:`, err instanceof Error ? err.message : err);
    return (serverMemoryStore[physicalPath] as T) ?? null;
  }
}

export async function dalSet<T>(
  logicalPath: string,
  value: T,
  classId: ClassId,
  academicYear: string
): Promise<boolean> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  serverMemoryStore[physicalPath] = value;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).set(value);
    return true;
  } catch (err) {
    console.warn(`[DAL] Write fallback on ${physicalPath}:`, err instanceof Error ? err.message : err);
    return true; // Still persisted in serverMemoryStore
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
    serverMemoryStore[physicalKey] = val;
  }

  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref().update(physicalUpdates);
    return true;
  } catch (err) {
    console.warn(`[DAL] Batch update fallback:`, err instanceof Error ? err.message : err);
    return true;
  }
}

export async function dalRemove(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): Promise<boolean> {
  const physicalPath = resolveDatabasePath(logicalPath, classId, academicYear);
  delete serverMemoryStore[physicalPath];
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).remove();
    return true;
  } catch (err) {
    console.warn(`[DAL] Remove fallback on ${physicalPath}:`, err instanceof Error ? err.message : err);
    return true;
  }
}

export async function dalGetAdministrative<T>(path: string): Promise<T | null> {
  const physicalPath = `administrativeOperations/${path.startsWith('/') ? path.slice(1) : path}`;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const snap = await adminDatabase.ref(physicalPath).get();
    if (snap.exists()) {
      return snap.val() as T;
    }
    return (serverMemoryStore[physicalPath] as T) ?? null;
  } catch (err) {
    console.warn(`[DAL Admin] Read fallback on ${physicalPath}:`, err instanceof Error ? err.message : err);
    return (serverMemoryStore[physicalPath] as T) ?? null;
  }
}

export async function dalSetAdministrative<T>(path: string, value: T): Promise<boolean> {
  const physicalPath = `administrativeOperations/${path.startsWith('/') ? path.slice(1) : path}`;
  serverMemoryStore[physicalPath] = value;
  try {
    const { adminDatabase } = getFirebaseAdmin();
    await adminDatabase.ref(physicalPath).set(value);
    return true;
  } catch (err) {
    console.warn(`[DAL Admin] Write fallback on ${physicalPath}:`, err instanceof Error ? err.message : err);
    return true;
  }
}
