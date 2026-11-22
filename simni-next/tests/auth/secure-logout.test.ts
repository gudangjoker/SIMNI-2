import { describe, it, expect, vi, beforeEach } from 'vitest';
import { secureLogout } from '@/lib/auth/secure-logout';
import { mutationQueue } from '@/lib/sync/mutation-queue';
import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';

vi.mock('@/lib/sync/mutation-queue', () => ({
  mutationQueue: {
    getCounts: vi.fn(),
  },
}));

const mockSignOut = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/firebase/client', () => ({
  getFirebaseClient: () => ({
    auth: { signOut: mockSignOut },
  }),
}));

vi.mock('@/lib/cache/idb', () => ({
  STORES: {
    SNAPSHOTS: 'snapshots',
    MUTATIONS: 'mutations',
    DIRTY_KEYS: 'dirtyKeys',
  },
  openSIMNIDatabase: vi.fn(),
}));

describe('Auth Layer: Secure Logout (secure-logout.ts)', () => {
  let mockClear: ReturnType<typeof vi.fn>;
  let mockTx: { objectStore: ReturnType<typeof vi.fn> };
  let mockDb: { transaction: ReturnType<typeof vi.fn> };
  let mockCacheDelete: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();

    mockClear = vi.fn();
    mockTx = {
      objectStore: vi.fn().mockReturnValue({ clear: mockClear }),
    };
    mockDb = {
      transaction: vi.fn().mockReturnValue(mockTx),
    };
    vi.mocked(openSIMNIDatabase).mockResolvedValue(mockDb as unknown as IDBDatabase);

    mockCacheDelete = vi.fn().mockResolvedValue(true);
    const mockCaches = {
      keys: vi.fn().mockResolvedValue(['cache-v1', 'cache-v2']),
      delete: mockCacheDelete,
    };

    const mockLocalStorage: Record<string, string> = {
      simni_current_user: 'user_val',
      simni_academic_year: '2026-2027',
      other_item: 'keep',
    };

    const mockSessionStorage: Record<string, string> = {
      sess_item: 'abc',
    };

    // Setup window environment
    global.window = {
      confirm: vi.fn().mockReturnValue(true),
      location: { href: '' },
      caches: mockCaches,
      localStorage: {
        removeItem: vi.fn((key: string) => { delete mockLocalStorage[key]; }),
        getItem: vi.fn((key: string) => mockLocalStorage[key]),
      },
      sessionStorage: {
        clear: vi.fn(() => {
          Object.keys(mockSessionStorage).forEach((k) => delete mockSessionStorage[k]);
        }),
      },
      document: {
        cookie: '',
      },
    } as unknown as Window & typeof globalThis;

    global.document = window.document;
    global.localStorage = window.localStorage;
    global.sessionStorage = window.sessionStorage;
    (global as unknown as { caches: typeof mockCaches }).caches = mockCaches;
    global.fetch = vi.fn().mockResolvedValue({ ok: true } as unknown as Response);
  });

  it('1. Membatalkan proses logout jika user membatalkan konfirmasi mutasi yang tertunda', async () => {
    vi.mocked(mutationQueue.getCounts).mockResolvedValue({
      total: 3,
      pending: 3,
      authRequired: 0,
      failed: 0,
      conflict: 0,
    });
    vi.mocked(window.confirm).mockReturnValue(false);

    await secureLogout();

    expect(window.confirm).toHaveBeenCalled();
    expect(mockClear).not.toHaveBeenCalled();
    expect(window.location.href).toBe('');
  });

  it('2. Membersihkan snapshot IndexedDB, cacheStorage, storage lokal, dan redirect saat berhasil logout', async () => {
    vi.mocked(mutationQueue.getCounts).mockResolvedValue({
      total: 0,
      pending: 0,
      authRequired: 0,
      failed: 0,
      conflict: 0,
    });

    await secureLogout();

    // 1. Snapshot IndexedDB dibersihkan (tapi MUTATIONS tidak disentuh)
    expect(mockDb.transaction).toHaveBeenCalledWith([STORES.SNAPSHOTS], 'readwrite');
    expect(mockClear).toHaveBeenCalled();

    // 2. CacheStorage dibersihkan
    expect(mockCacheDelete).toHaveBeenCalledTimes(2);

    // 3. LocalStorage & SessionStorage dibersihkan (termasuk PII cache)
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_current_user');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_academic_year');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_accounts');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_student_proposals');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_alumni_records');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('simni_mutation_records');
    expect(window.sessionStorage.clear).toHaveBeenCalled();

    // 4. Firebase Auth client persistence diputus
    expect(mockSignOut).toHaveBeenCalled();

    // 4. Server session cookie dihapus via API & client cookie fallback direset
    expect(global.fetch).toHaveBeenCalledWith('/api/auth/session', { method: 'DELETE' });
    expect(document.cookie).toMatch(/Expires=Thu, 01 Jan 1970/);

    // 5. Redirection ke /login
    expect(window.location.href).toBe('/login');
  });

  it('3. Tetap menyelesaikan logout dan redirect jika ada operasi pembersihan yang gagal (Graceful Fail-Safe)', async () => {
    vi.mocked(mutationQueue.getCounts).mockRejectedValue(new Error('Queue unavailable'));
    vi.mocked(openSIMNIDatabase).mockRejectedValue(new Error('IDB blocked'));
    vi.mocked(global.fetch).mockRejectedValue(new Error('Network error on session delete'));

    await secureLogout();

    expect(window.location.href).toBe('/login');
  });

  it('4. Membersihkan seluruh kunci dinamik SIMNI_MOCK_ dan firebase: kecuali simni_theme', async () => {
    vi.mocked(mutationQueue.getCounts).mockResolvedValue({
      total: 0,
      pending: 0,
      authRequired: 0,
      failed: 0,
      conflict: 0,
    });

    Object.assign(window.localStorage, {
      'SIMNI_MOCK_workspaces/ws_kelas3a': '{}',
      'firebase:authUser:default': '{}',
      simni_theme: 'dark',
    });

    await secureLogout();

    expect(window.localStorage.removeItem).toHaveBeenCalledWith('SIMNI_MOCK_workspaces/ws_kelas3a');
    expect(window.localStorage.removeItem).toHaveBeenCalledWith('firebase:authUser:default');
    expect(window.localStorage.removeItem).not.toHaveBeenCalledWith('simni_theme');
  });

  it('5. Menghapus database IndexedDB lokal SIMNIDraftsDB saat logout', async () => {
    vi.mocked(mutationQueue.getCounts).mockResolvedValue({
      total: 0,
      pending: 0,
      authRequired: 0,
      failed: 0,
      conflict: 0,
    });

    const deleteDatabaseSpy = vi.fn();
    (global as unknown as { indexedDB: { deleteDatabase: typeof deleteDatabaseSpy } }).indexedDB = {
      deleteDatabase: deleteDatabaseSpy,
    };

    await secureLogout();

    expect(deleteDatabaseSpy).toHaveBeenCalledWith('SIMNIDraftsDB');
  });
});
