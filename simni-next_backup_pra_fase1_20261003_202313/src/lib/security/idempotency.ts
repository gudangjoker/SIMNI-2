import 'server-only';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export interface IdempotencyCheckResult {
  alreadyProcessed: boolean;
  timestamp?: number;
}

/**
 * Server-side Idempotency Guard (Phase 5 - Offline & Sync Engine)
 * Prevents duplicate execution of mutations replayed by network retries or offline sync.
 */
export async function checkAndRecordIdempotency(
  mutationId?: string | null,
  actorUid = 'system'
): Promise<IdempotencyCheckResult> {
  if (!mutationId || typeof mutationId !== 'string' || mutationId.length < 5) {
    return { alreadyProcessed: false };
  }

  try {
    const { adminDatabase } = getFirebaseAdmin();
    const sanitizedId = mutationId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const ref = adminDatabase.ref(`administrativeOperations/processedMutations/${sanitizedId}`);

    const snapshot = await ref.get();
    if (snapshot.exists()) {
      const data = snapshot.val();
      return {
        alreadyProcessed: true,
        timestamp: data.processedAt
      };
    }

    // Record as processed
    await ref.set({
      mutationId: sanitizedId,
      actorUid,
      processedAt: Date.now()
    });

    return { alreadyProcessed: false };
  } catch (err) {
    console.warn('[IdempotencyGuard] Warning checking mutation idempotency:', err);
    return { alreadyProcessed: false };
  }
}
