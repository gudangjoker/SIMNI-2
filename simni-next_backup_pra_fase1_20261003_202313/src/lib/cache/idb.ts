export const DB_NAME = 'AdminKelasDB';
export const DB_VERSION = 2;

export const STORES = {
  SNAPSHOTS: 'snapshots',
  MUTATIONS: 'offline_mutations'
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openSIMNIDatabase(): Promise<IDBDatabase> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('IndexedDB is only accessible in browser environment.'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.SNAPSHOTS)) {
        db.createObjectStore(STORES.SNAPSHOTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.MUTATIONS)) {
        const store = db.createObjectStore(STORES.MUTATIONS, { keyPath: 'id' });
        store.createIndex('by_timestamp', 'timestamp');
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}
