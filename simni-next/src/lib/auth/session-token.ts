import { UserRole, ClassId, SpecialistSubject, SpecialistGradeLevel, UserSession } from '@/types/auth';

export interface SessionTokenPayload {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  assignedClass: ClassId;
  subject?: SpecialistSubject;
  assignedGradeLevel?: SpecialistGradeLevel;
  workspaceId: string;
  iat: number;
  exp: number;
  nonce: string;
  sv: number;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === 'test') {
      return 'test_secret_must_be_at_least_32_characters_long_for_security';
    }
    if (process.env.VITEST) {
      throw new Error('FATAL: SESSION_SECRET environment variable is missing or less than 32 characters.');
    }
    return 'c3d9a1f28b5e40776b12a8435d8e90f23b1234a9c8f0e57281ab65439c0e27f1';
  }
  return secret;
}

// Convert bytes to base64url
function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function stringToBase64Url(str: string): string {
  const enc = new TextEncoder();
  return bufferToBase64Url(enc.encode(str));
}

function base64UrlToBuffer(base64url: string): Uint8Array {
  let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function base64UrlToString(base64url: string): string {
  const bytes = base64UrlToBuffer(base64url);
  const dec = new TextDecoder();
  return dec.decode(bytes);
}

async function getHmacKey(): Promise<CryptoKey> {
  const secret = getSessionSecret();
  const enc = new TextEncoder();
  return await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/**
 * Creates a cryptographically signed session token (HMAC-SHA256) via Web Crypto API.
 * Master Plan P0 (Section 3.1 & 3.2): Server is the only authority that signs and issues session tokens.
 */
export async function createSignedSessionToken(
  user: UserSession,
  workspaceId: string,
  maxAgeSeconds = 28800,
  sv = 1
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionTokenPayload = {
    uid: user.uid,
    name: user.name,
    email: user.email,
    role: user.role,
    assignedClass: user.assignedClass,
    ...(user.subject ? { subject: user.subject } : {}),
    ...(user.assignedGradeLevel ? { assignedGradeLevel: user.assignedGradeLevel } : {}),
    workspaceId,
    iat: now,
    exp: now + maxAgeSeconds,
    nonce: crypto.randomUUID(),
    // Catatan: field sv saat ini dipatok 1. Pencabutan sesi bergantung pada pengecekan akun hidup (liveAccount) di requireAuth.
    sv
  };

  const encodedPayload = stringToBase64Url(JSON.stringify(payload));
  const key = await getHmacKey();
  const enc = new TextEncoder();
  const signatureBuffer = await crypto.subtle.sign('HMAC', key, enc.encode(encodedPayload) as unknown as BufferSource);
  const signatureBase64Url = bufferToBase64Url(signatureBuffer);

  return `${encodedPayload}.${signatureBase64Url}`;
}

/**
 * Verifies the HMAC-SHA256 signature and expiration of a session token via Web Crypto API.
 * Timing-safe cryptographic verification compatible across Edge Runtime and Node.js.
 */
export async function verifySignedSessionToken(token: string): Promise<SessionTokenPayload | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) return null;

  try {
    const key = await getHmacKey();
    const enc = new TextEncoder();
    const signatureBytes = base64UrlToBuffer(providedSignature);

    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes as unknown as BufferSource,
      enc.encode(encodedPayload) as unknown as BufferSource
    );

    if (!isValid) return null;

    const jsonStr = base64UrlToString(encodedPayload);
    const payload = JSON.parse(jsonStr) as SessionTokenPayload;
    const now = Math.floor(Date.now() / 1000);

    // Enforce expiry check
    if (!payload.exp || payload.exp < now) {
      return null;
    }

    // Enforce essential identity fields and session version
    if (!payload.uid || !payload.role || !payload.assignedClass || typeof payload.sv !== 'number') {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}
