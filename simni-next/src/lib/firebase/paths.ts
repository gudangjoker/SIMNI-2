import { ClassId } from '@/types/auth';
import { workspaceIdForClass } from '../auth/workspace-registry';

const FORBIDDEN_RTDB_CHARS = /[.#$\[\]%\\]/;

/**
 * Validates that every segment of a logical RTDB path is safe (no '..', '.', empty, or RTDB-forbidden chars).
 */
export function assertSafeRtdbPath(rawPath: string): string {
  const normalizedPath = rawPath.replace(/^\/+|\/+$/g, '');
  if (!normalizedPath) {
    throw new Error('Path database tidak boleh kosong.');
  }
  const segments = normalizedPath.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || FORBIDDEN_RTDB_CHARS.test(seg) || /[\x00-\x1F\x7F]/.test(seg)) {
      throw new Error(`Segmen path database tidak valid atau mengandung karakter terlarang: '${seg}'`);
    }
  }
  return normalizedPath;
}

export function resolveDatabasePath(
  logicalPath: string,
  classId: ClassId,
  academicYear: string
): string {
  const wsId = workspaceIdForClass(classId);
  const safeYear = assertSafeRtdbPath(academicYear);
  const normalizedPath = assertSafeRtdbPath(logicalPath);

  if (normalizedPath === 'Pengaturan/Identitas' || normalizedPath.startsWith('Pengaturan/Identitas/')) {
    return `workspaces/${wsId}/settings/identity`;
  }

  return `workspaces/${wsId}/academicYears/${safeYear}/${normalizedPath}`;
}
