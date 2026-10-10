/**
 * Request Correlation ID Generator and Propagator (Phase 7 - Centralized Audit Trail)
 */

export function generateCorrelationId(): string {
  return `req_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}

export function getOrGenerateCorrelationId(req?: Request): string {
  if (req) {
    const existing = req.headers.get('x-request-id') || req.headers.get('x-correlation-id');
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
  }
  return generateCorrelationId();
}
