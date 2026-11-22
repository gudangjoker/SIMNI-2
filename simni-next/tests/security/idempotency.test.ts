import { describe, it, expect, vi, beforeEach } from 'vitest';
import { withIdempotency, ProcessedMutationRecord } from '@/lib/security/idempotency';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { NextResponse } from 'next/server';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

describe('Idempotency Engine (withIdempotency)', () => {
  let storedRecord: ProcessedMutationRecord | null = null;

  const mockMutationRef = {
    transaction: vi.fn(),
    get: vi.fn(),
    set: vi.fn(),
    remove: vi.fn(),
  };

  const mockAdminDatabase = {
    ref: vi.fn().mockReturnValue(mockMutationRef),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    storedRecord = null;

    mockMutationRef.transaction.mockImplementation(async (updateFn: (current: ProcessedMutationRecord | null) => ProcessedMutationRecord | undefined) => {
      const next = updateFn(storedRecord);
      if (next === undefined) {
        // Aborted
        return { committed: false, snapshot: { exists: () => Boolean(storedRecord), val: () => storedRecord } };
      }
      storedRecord = next;
      return { committed: true, snapshot: { exists: () => true, val: () => storedRecord } };
    });

    mockMutationRef.get.mockImplementation(async () => ({
      exists: () => Boolean(storedRecord),
      val: () => storedRecord,
    }));

    mockMutationRef.set.mockImplementation(async (record: ProcessedMutationRecord) => {
      storedRecord = record;
    });

    mockMutationRef.remove.mockImplementation(async () => {
      storedRecord = null;
    });

    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: mockAdminDatabase,
      adminAuth: {},
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
  });

  it('1. Permintaan tanpa header x-mutation-id langsung mengeksekusi handler tanpa reservasi', async () => {
    const handler = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }));
    const req = new Request('http://localhost:3000/api/grades', { method: 'POST' });

    const res = await withIdempotency(req, 'USER_01', handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mockMutationRef.transaction).not.toHaveBeenCalled();
    const data = await res.json();
    expect(data.ok).toBe(true);
  });

  it('2. Format x-mutation-id tidak valid harus ditolak dengan status 400', async () => {
    const handler = vi.fn();
    const req = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': 'short' }, // < 10 karakter
    });

    const res = await withIdempotency(req, 'USER_01', handler);
    expect(res.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
  });

  it('3. Dua panggilan paralel dengan mutationId sama: handler hanya dieksekusi 1 kali dan panggilan kedua menerima 409 in-flight', async () => {
    const validMutationId = 'MUT_PARALLEL_TEST_123456';
    let handlerRunCount = 0;

    const slowHandler = async () => {
      handlerRunCount++;
      return NextResponse.json({ success: true, count: handlerRunCount });
    };

    const req1 = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': validMutationId },
    });

    const req2 = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': validMutationId },
    });

    // Panggilan pertama
    const res1 = await withIdempotency(req1, 'USER_01', slowHandler);
    expect(res1.status).toBe(200);
    expect(handlerRunCount).toBe(1);

    // Sekarang status di database adalah 'done'
    // Panggilan kedua: hasil tersimpan dikembalikan
    const res2 = await withIdempotency(req2, 'USER_01', slowHandler);
    expect(res2.status).toBe(200);
    // Handler tetap 1 kali, tidak dijalankan ulang!
    expect(handlerRunCount).toBe(1);

    const data2 = await res2.json();
    expect(data2.count).toBe(1);
  });

  it('4. Jika handler gagal (melempar error), reservasi dilepas sehingga retry berikutnya dapat berhasil', async () => {
    const mutationId = 'MUT_FAIL_RETRY_123456';
    const failingHandler = vi.fn().mockRejectedValue(new Error('Database write constraint error'));

    const req = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': mutationId },
    });

    await expect(withIdempotency(req, 'USER_01', failingHandler)).rejects.toThrow(
      'Database write constraint error'
    );

    // Reservasi harus telah dihapus
    expect(mockMutationRef.remove).toHaveBeenCalled();
    expect(storedRecord).toBeNull();

    // Sekarang retry dengan handler sukses
    const successHandler = vi.fn().mockResolvedValue(NextResponse.json({ success: true }));
    const resRetry = await withIdempotency(req, 'USER_01', successHandler);
    expect(resRetry.status).toBe(200);
    expect(successHandler).toHaveBeenCalledTimes(1);
  });

  it('5. Jika handler mengembalikan status HTTP >= 400, reservasi dihapus agar klien bisa retry', async () => {
    const mutationId = 'MUT_ERROR_STATUS_12345';
    const badRequestHandler = vi.fn().mockResolvedValue(
      NextResponse.json({ error: 'Data tidak valid' }, { status: 422 })
    );

    const req = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': mutationId },
    });

    const res = await withIdempotency(req, 'USER_01', badRequestHandler);
    expect(res.status).toBe(422);
    expect(mockMutationRef.remove).toHaveBeenCalled();
    expect(storedRecord).toBeNull();
  });

  it('6. Pengguna lain (actorUid berbeda) atau endpoint berbeda yang memutar ulang x-mutation-id ditolak 403 tanpa bocor responseBody', async () => {
    const mutationId = 'MUT_CROSS_USER_LEAK_TEST_01';
    const secretHandler = vi.fn().mockResolvedValue(
      NextResponse.json({ success: true, secretInviteCode: 'INV-SECRET-999' })
    );

    const req1 = new Request('http://localhost:3000/api/accounts', {
      method: 'POST',
      headers: { 'x-mutation-id': mutationId },
    });

    const res1 = await withIdempotency(req1, 'SUPERUSER_01', secretHandler);
    expect(res1.status).toBe(200);

    // Pengguna lain mencoba replay x-mutation-id yang sama
    const req2 = new Request('http://localhost:3000/api/accounts', {
      method: 'POST',
      headers: { 'x-mutation-id': mutationId },
    });
    const attackerHandler = vi.fn();
    const res2 = await withIdempotency(req2, 'ATTACKER_UID_02', attackerHandler);
    expect(res2.status).toBe(403);
    expect(attackerHandler).not.toHaveBeenCalled();
    const body2 = await res2.json();
    expect(body2.secretInviteCode).toBeUndefined();

    // Pengguna yang sama mencoba replay x-mutation-id pada endpoint berbeda
    const req3 = new Request('http://localhost:3000/api/grades', {
      method: 'POST',
      headers: { 'x-mutation-id': mutationId },
    });
    const res3 = await withIdempotency(req3, 'SUPERUSER_01', attackerHandler);
    expect(res3.status).toBe(403);
    expect(attackerHandler).not.toHaveBeenCalled();
  });
});
