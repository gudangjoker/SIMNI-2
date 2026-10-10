import { describe, it, expect, vi, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import {
  IndexedDBMutationQueue,
  QueuedMutation,
  calculateBackoffDelay
} from '@/lib/sync/mutation-queue';
import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';

describe('Offline Mutation Queue & Sync Response Matrix (tests/sync/mutation-queue.test.ts)', () => {
  let queueInstance: IndexedDBMutationQueue;

  beforeEach(async () => {
    vi.clearAllMocks();

    // Reset window mock for custom event listener
    if (typeof globalThis.window === 'undefined') {
      (globalThis as unknown as { window: unknown }).window = {
        dispatchEvent: vi.fn(),
        addEventListener: vi.fn(),
      };
    }

    // Set online
    if (typeof globalThis.navigator === 'undefined') {
      (globalThis as unknown as { navigator: unknown }).navigator = { onLine: true };
    } else {
      Object.defineProperty(globalThis.navigator, 'onLine', {
        value: true,
        configurable: true,
        writable: true,
      });
    }

    // Clear mutations store in fake-indexeddb
    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).clear();

    queueInstance = new IndexedDBMutationQueue();
  });

  it('1. Backoff calculation formula harus menghasilkan delay eksponensial dalam batas wajar', () => {
    const delay1 = calculateBackoffDelay(1);
    expect(delay1).toBeGreaterThanOrEqual(1600);
    expect(delay1).toBeLessThanOrEqual(2400);

    const delay5 = calculateBackoffDelay(5);
    expect(delay5).toBeGreaterThanOrEqual(25000);
  });

  it('2. Respons 200 OK: Mutasi berhasil dikirim dan dihapus dari IndexedDB', async () => {
    const mockMutation: QueuedMutation = {
      id: 'MUT_TEST_200',
      endpoint: '/api/grades',
      method: 'POST',
      payload: { studentId: 'S1', score: 90 },
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
    };

    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).put(mockMutation);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true }),
    } as unknown as Response);

    await queueInstance.processQueue();

    // Mutasi harus terhapus dari basis data lokal
    const remaining = await queueInstance.getAll();
    expect(remaining.length).toBe(0);
  });

  it('3. Respons 401 / 403: Status menjadi auth_required, antrean di-pause, TIDAK dihapus dari IndexedDB', async () => {
    const mockMutation: QueuedMutation = {
      id: 'MUT_TEST_401',
      endpoint: '/api/grades',
      method: 'POST',
      payload: { studentId: 'S1', score: 90 },
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
    };

    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).put(mockMutation);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Unauthorized' }),
    } as unknown as Response);

    await queueInstance.processQueue();

    const remaining = await queueInstance.getAll();
    expect(remaining.length).toBe(1);
    expect(remaining[0].status).toBe('auth_required');
    expect(remaining[0].errorMessage).toMatch(/Sesi kedaluwarsa/);
  });

  it('4. Respons 409 Conflict: Status menjadi conflict, TIDAK dihapus, rincian konflik tersimpan', async () => {
    const mockMutation: QueuedMutation = {
      id: 'MUT_TEST_409',
      endpoint: '/api/students',
      method: 'PUT',
      payload: { nisn: '0123456789', version: 1, nama: 'Nama Baru' },
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
    };

    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).put(mockMutation);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Versi data telah berubah di server (konflik versi 2 vs 1)' }),
    } as unknown as Response);

    await queueInstance.processQueue();

    const remaining = await queueInstance.getAll();
    expect(remaining.length).toBe(1);
    expect(remaining[0].status).toBe('conflict');
    expect(remaining[0].conflictDetails).toMatch(/Versi data telah berubah/);
  });

  it('5. Respons 422 Unprocessable Entity: Status menjadi failed, TIDAK dihapus, menunggu tinjauan', async () => {
    const mockMutation: QueuedMutation = {
      id: 'MUT_TEST_422',
      endpoint: '/api/students',
      method: 'POST',
      payload: { nama: '' },
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
    };

    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).put(mockMutation);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({ error: 'Validasi skema gagal: nama tidak boleh kosong' }),
    } as unknown as Response);

    await queueInstance.processQueue();

    const remaining = await queueInstance.getAll();
    expect(remaining.length).toBe(1);
    expect(remaining[0].status).toBe('failed');
    expect(remaining[0].errorMessage).toMatch(/Validasi skema gagal/);
  });

  it('6. Respons 503 Service Unavailable: retryCount bertambah, nextAttemptAt dijadwalkan, data TIDAK hilang', async () => {
    const mockMutation: QueuedMutation = {
      id: 'MUT_TEST_503',
      endpoint: '/api/grades',
      method: 'POST',
      payload: { score: 100 },
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
    };

    const db = await openSIMNIDatabase();
    const tx = db.transaction(STORES.MUTATIONS, 'readwrite');
    await tx.objectStore(STORES.MUTATIONS).put(mockMutation);

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ error: 'Database under maintenance' }),
    } as unknown as Response);

    await queueInstance.processQueue();

    const remaining = await queueInstance.getAll();
    expect(remaining.length).toBe(1);
    expect(remaining[0].retryCount).toBe(1);
    expect(remaining[0].nextAttemptAt).toBeDefined();
    expect(remaining[0].nextAttemptAt!).toBeGreaterThan(Date.now());
  });
});
