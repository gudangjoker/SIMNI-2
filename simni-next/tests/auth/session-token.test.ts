import { describe, it, expect } from 'vitest';
import {
  createSignedSessionToken,
  verifySignedSessionToken,
  SessionTokenPayload
} from '@/lib/auth/session-token';
import { UserSession } from '@/types/auth';

describe('Session Token Cryptographic Module (HMAC-SHA256)', () => {
  const mockUser: UserSession = {
    uid: 'USR_TEST_001',
    name: 'Ustadzah Salma',
    email: 'salma@sekolah.id',
    role: 'guru_kelas',
    assignedClass: '3A',
  };

  it('1. Token valid harus lolos verifikasi dan mempertahankan seluruh payload identitas', async () => {
    const token = await createSignedSessionToken(mockUser, 'ws_kelas3a', 3600, 1);
    expect(typeof token).toBe('string');
    expect(token.includes('.')).toBe(true);

    const verified = await verifySignedSessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.uid).toBe(mockUser.uid);
    expect(verified?.role).toBe(mockUser.role);
    expect(verified?.assignedClass).toBe('3A');
    expect(verified?.workspaceId).toBe('ws_kelas3a');
    expect(verified?.sv).toBe(1);
    expect(verified?.nonce).toBeDefined();
    expect(verified?.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it('2. Payload yang diubah/dimanipulasi (tampered) harus ditolak', async () => {
    const token = await createSignedSessionToken(mockUser, 'ws_kelas3a', 3600, 1);
    const [payloadPart, sigPart] = token.split('.');

    // Decode payload, ubah role menjadi superuser, lalu encode kembali
    const decoded = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as SessionTokenPayload;
    decoded.role = 'superuser';
    const tamperedPayloadPart = Buffer.from(JSON.stringify(decoded)).toString('base64url');

    const tamperedToken = `${tamperedPayloadPart}.${sigPart}`;
    const result = await verifySignedSessionToken(tamperedToken);
    expect(result).toBeNull();
  });

  it('3. Tanda tangan (signature) yang diubah/dipalsukan harus ditolak', async () => {
    const token = await createSignedSessionToken(mockUser, 'ws_kelas3a', 3600, 1);
    const [payloadPart, sigPart] = token.split('.');

    // Rusak satu karakter signature
    const corruptedSig = sigPart.slice(0, -2) + (sigPart.endsWith('A') ? 'B' : 'A');
    const forgedToken = `${payloadPart}.${corruptedSig}`;

    const result = await verifySignedSessionToken(forgedToken);
    expect(result).toBeNull();
  });

  it('4. Token yang sudah kedaluwarsa (expired) harus ditolak', async () => {
    // maxAgeSeconds negatif (-100 detik di masa lalu)
    const expiredToken = await createSignedSessionToken(mockUser, 'ws_kelas3a', -100, 1);
    const result = await verifySignedSessionToken(expiredToken);
    expect(result).toBeNull();
  });

  it('5. Token tanpa field esensial (uid, role, assignedClass, sv) harus ditolak', async () => {
    const incompleteUser = { ...mockUser, uid: '', role: '' as unknown } as UserSession;
    const token = await createSignedSessionToken(incompleteUser, 'ws_kelas3a', 3600, 1);
    const result = await verifySignedSessionToken(token);
    expect(result).toBeNull();
  });

  it('6. Format token tidak valid (tanpa titik atau bagian kosong) harus ditolak', async () => {
    expect(await verifySignedSessionToken('')).toBeNull();
    expect(await verifySignedSessionToken('invalid-token-without-dot')).toBeNull();
    expect(await verifySignedSessionToken('part1.part2.part3')).toBeNull();
  });

  it('7. Tanpa SESSION_SECRET di luar test environment harus melempar error', async () => {
    const originalSecret = process.env.SESSION_SECRET;
    const originalNodeEnv = process.env.NODE_ENV;

    try {
      delete process.env.SESSION_SECRET;
      // Set to production mode
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';

      await expect(createSignedSessionToken(mockUser, 'ws_kelas3a')).rejects.toThrow(
        /SESSION_SECRET environment variable is missing/
      );
    } finally {
      process.env.SESSION_SECRET = originalSecret;
      (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    }
  });
});
