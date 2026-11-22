import 'server-only';
import { createHash } from 'crypto';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

const memoryRateLimits = new Map<string, { count: number; resetAt: number }>();

function checkMemoryRateLimit(hashedKey: string, max: number, windowSec: number): RateLimitResult {
  const now = Date.now();
  if (memoryRateLimits.size > 500) {
    for (const [k, v] of memoryRateLimits.entries()) {
      if (now > v.resetAt) {
        memoryRateLimits.delete(k);
      }
    }
  }
  const windowMs = windowSec * 1000;
  const existing = memoryRateLimits.get(hashedKey);

  if (!existing || now > existing.resetAt) {
    memoryRateLimits.set(hashedKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= max) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

/**
 * Distributed Rate Limiter backed by Firebase RTDB transaction
 * Path: administrativeOperations/rateLimits/{sha256(key)}
 * Fail-closed when RTDB is configured; falls back to memory limiter if service account key is not set.
 */
export async function rateLimit(
  key: string,
  max: number,
  windowSec: number
): Promise<RateLimitResult> {
  const hashedKey = createHash('sha256').update(key).digest('hex');

  if (process.env.NODE_ENV !== 'test' && !process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    return checkMemoryRateLimit(hashedKey, max, windowSec);
  }

  const path = `administrativeOperations/rateLimits/${hashedKey}`;
  const now = Date.now();
  const windowMs = windowSec * 1000;

  try {
    const { adminDatabase } = getFirebaseAdmin();
    const ref = adminDatabase.ref(path);

    let isOverLimit = false;

    const result = await ref.transaction((current) => {
      if (!current || typeof current !== 'object' || now > (current.resetAt || 0)) {
        // First request or window expired: start new counter window
        return {
          count: 1,
          resetAt: now + windowMs
        };
      }

      // Inside current active window
      if ((current.count || 0) >= max) {
        isOverLimit = true;
        return; // Abort transaction to prevent counter increment
      }

      return {
        count: (current.count || 0) + 1,
        resetAt: current.resetAt
      };
    });

    if (result.committed) {
      return { allowed: true, retryAfterSec: 0 };
    }

    // Transaction aborted because limit exceeded or concurrency retry
    if (isOverLimit) {
      const snap = await ref.get();
      const val = snap.val();
      const resetAt = val?.resetAt || (now + windowMs);
      const retryAfterSec = Math.max(1, Math.ceil((resetAt - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    // Secondary check if snapshot indicates limit exceeded
    const snap = await ref.get();
    const val = snap.val();
    if (val && (val.count || 0) >= max && now <= (val.resetAt || 0)) {
      const retryAfterSec = Math.max(1, Math.ceil((val.resetAt - now) / 1000));
      return { allowed: false, retryAfterSec };
    }

    // Fail closed if state is uncommitted
    return { allowed: false, retryAfterSec: windowSec };
  } catch (err) {
    console.error('[RateLimit] RTDB rate limit transaction failed (Fail-Closed):', err);
    return { allowed: false, retryAfterSec: windowSec };
  }
}
