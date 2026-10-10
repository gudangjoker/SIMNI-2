import crypto from 'node:crypto';

/**
 * Serializes any JavaScript value to JSON with recursively sorted object keys.
 * Ensures consistent canonical string representation for cryptographic hashing.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalizeJson(item)).join(',') + ']';
  }

  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  const pairs = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${canonicalizeJson(obj[key])}`
  );
  return '{' + pairs.join(',') + '}';
}

/**
 * Computes SHA-256 checksum from canonically serialized JSON data.
 */
export function computeCanonicalChecksum(data: unknown): string {
  const canonicalJson = canonicalizeJson(data);
  return crypto.createHash('sha256').update(canonicalJson).digest('hex');
}
