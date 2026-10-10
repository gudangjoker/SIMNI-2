/**
 * Cryptographic Checksum Engine (Web Crypto API) for Versioned Backups (Phase 6)
 */

export async function calculateSha256(content: string): Promise<string> {
  const enc = new TextEncoder();
  const data = enc.encode(content);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyChecksum(content: string, expectedChecksum: string): Promise<boolean> {
  if (!content || !expectedChecksum) return false;
  const calculated = await calculateSha256(content);
  return calculated.toLowerCase() === expectedChecksum.toLowerCase();
}
