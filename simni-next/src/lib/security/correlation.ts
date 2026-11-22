/**
 * Request Correlation ID Generator and Propagator (Phase 7 - Centralized Audit Trail)
 */

const SAFE_CORRELATION_ID_REGEX = /^[a-zA-Z0-9._-]{1,64}$/;

export function generateCorrelationId(): string {
  return `req_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

export function getOrGenerateCorrelationId(req?: Request): string {
  if (req) {
    const existing = req.headers.get('x-request-id') || req.headers.get('x-correlation-id');
    if (existing) {
      const trimmed = existing.trim();
      if (SAFE_CORRELATION_ID_REGEX.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return generateCorrelationId();
}
