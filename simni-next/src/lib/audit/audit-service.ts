import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { assertSafeRtdbPath } from '@/lib/firebase/paths';
import { UserRole } from '@/types/auth';

export type AuditAction =
  | 'AUTH_LOGIN'
  | 'AUTH_LOGOUT'
  | 'AUTH_PASSWORD_RESET'
  | 'STUDENT_CREATE'
  | 'STUDENT_UPDATE'
  | 'STUDENT_DELETE'
  | 'STUDENT_PROMOTED'
  | 'STUDENT_GRADUATED'
  | 'STUDENT_MUTATED'
  | 'GRADE_UPDATE'
  | 'GRADE_BATCH_UPDATE'
  | 'ACADEMIC_YEAR_TRANSITION'
  | 'ADMIN_SYNC_IDENTITY'
  | 'ADMIN_ARCHIVE_YEAR'
  | 'ADMIN_PURGE_TEMP'
  | 'ADMIN_PURGE_MUTATIONS'
  | 'ADMIN_OPERATION'
  | 'ATTENDANCE_UPDATE'
  | 'JOURNAL_UPDATE'
  | 'DOCUMENT_UPDATE'
  | 'LPS_UPDATE'
  | 'NOTE_UPDATE'
  | 'SETTINGS_UPDATE'
  | 'BACKUP_RESTORE_COMMITTED';

export interface AuditLogEntry {
  id: string;
  requestId: string;
  timestamp: number;
  actorUid: string;
  actorName: string;
  actorRole: UserRole | 'system';
  action: AuditAction;
  workspaceId: string;
  targetEntity?: string;
  targetId?: string;
  details?: Record<string, unknown> | string;
  status: 'success' | 'failure';
}

/**
 * Enterprise Audit Trail Service (Phase 7 - Centralized Audit Trail)
 * Records immutable operational logs to the central database.
 */
export async function logAuditEvent(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<void> {
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const timestamp = Date.now();
    const id = `aud_${timestamp}_${crypto.randomUUID().slice(0, 8)}`;
    const workspaceId = entry.workspaceId || 'ws_admin';

    const fullEntry: AuditLogEntry = {
      ...entry,
      workspaceId,
      id,
      timestamp
    };

    const path = `auditLogs/${workspaceId}/${id}`;
    assertSafeRtdbPath(path);
    const ref = adminDatabase.ref(path);
    await ref.set(fullEntry);
  } catch (err) {
    console.warn('[AuditService] Failed to record audit log:', err);
  }
}

export async function getAuditLogs(
  workspaceId = 'ws_admin',
  limit = 100
): Promise<AuditLogEntry[]> {
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const path = `auditLogs/${workspaceId}`;
    assertSafeRtdbPath(path);
    const ref = adminDatabase.ref(path);
    const snapshot = await ref.orderByChild('timestamp').limitToLast(limit).get();
    if (snapshot.exists()) {
      const data = snapshot.val();
      const logs = Object.values(data) as AuditLogEntry[];
      return logs.sort((a, b) => b.timestamp - a.timestamp);
    }
  } catch (err) {
    console.warn('[AuditService] Failed to read audit logs:', err);
  }
  return [];
}
