export const DB_NAME = 'AdminKelasDB';
export const DB_VERSION = 3;

export const STORES = {
  SNAPSHOTS: 'snapshots',
  MUTATIONS: 'offline_mutations'
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openSIMNIDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is only accessible in browser environment or with polyfill.'));
  }

  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.SNAPSHOTS)) {
        db.createObjectStore(STORES.SNAPSHOTS, { keyPath: 'key' });
      }
      let store: IDBObjectStore;
      if (!db.objectStoreNames.contains(STORES.MUTATIONS)) {
        store = db.createObjectStore(STORES.MUTATIONS, { keyPath: 'id' });
      } else {
        store = request.transaction!.objectStore(STORES.MUTATIONS);
      }
      if (!store.indexNames.contains('by_timestamp')) {
        store.createIndex('by_timestamp', 'timestamp');
      }
      if (!store.indexNames.contains('by_status')) {
        store.createIndex('by_status', 'status');
      }
      if (!store.indexNames.contains('by_endpoint')) {
        store.createIndex('by_endpoint', 'endpoint');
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

export function resetSIMNIDatabasePromiseForTesting(): void {
  dbPromise = null;
}

