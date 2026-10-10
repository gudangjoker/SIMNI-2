import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';

export type MutationStatus = 'pending' | 'processing' | 'conflict' | 'failed';

export interface QueuedMutation {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  payload: unknown;
  timestamp: number;
  retryCount: number;
  status?: MutationStatus;
  conflictDetails?: string;
}

const STORE_NAME = STORES.MUTATIONS;

class IndexedDBMutationQueue {
  private isProcessing = false;
  private listeners: Array<() => void> = [];
  private pendingCount = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.refreshCount();
      window.addEventListener('online', () => {
        console.log('[MutationQueue] Koneksi online terdeteksi, memproses antrean...');
        this.processQueue();
      });
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(fn => fn());
  }

  public getPendingCount(): number {
    return this.pendingCount;
  }

  private async refreshCount(): Promise<number> {
    try {
      const db = await openSIMNIDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const countReq = tx.objectStore(STORE_NAME).count();
        countReq.onsuccess = () => {
          this.pendingCount = countReq.result;
          this.notify();
          resolve(this.pendingCount);
        };
        countReq.onerror = () => resolve(0);
      });
    } catch {
      return 0;
    }
  }

  public async getAll(): Promise<QueuedMutation[]> {
    try {
      const db = await openSIMNIDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result as QueuedMutation[]);
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  public async enqueue(
    endpoint: string,
    method: 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    payload: unknown
  ): Promise<boolean> {
    const mutationId = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const mutation: QueuedMutation = {
      id: mutationId,
      endpoint,
      method,
      payload,
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending'
    };

    // If online, attempt direct dispatch with Idempotency Key header
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      try {
        const res = await fetch(endpoint, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'x-mutation-id': mutationId
          },
          body: JSON.stringify(payload)
        });

        if (res.ok) {
          return true;
        }

        if (res.status === 409) {
          console.warn('[MutationQueue] Konflik versi terdeteksi saat direct dispatch');
          const errData = await res.json().catch(() => ({}));
          mutation.status = 'conflict';
          mutation.conflictDetails = errData.error || 'Konflik versi data.';
        }
      } catch (err) {
        console.warn(`[MutationQueue] Direct dispatch failed, queuing to IndexedDB: ${endpoint}`, err);
      }
    }

    // Persist to IndexedDB
    try {
      const db = await openSIMNIDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(mutation);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      await this.refreshCount();
      return true;
    } catch (err) {
      console.error('[MutationQueue] Gagal menyimpan ke IndexedDB:', err);
      return false;
    }
  }

  public async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    this.isProcessing = true;
    try {
      const queue = await this.getAll();
      if (queue.length === 0) return;

      const db = await openSIMNIDatabase();

      for (const mut of queue) {
        // Skip mutations paused due to unresolved conflict
        if (mut.status === 'conflict') continue;

        try {
          const res = await fetch(mut.endpoint, {
            method: mut.method,
            headers: {
              'Content-Type': 'application/json',
              'x-mutation-id': mut.id
            },
            body: JSON.stringify(mut.payload)
          });

          if (res.ok) {
            // Delete successfully synchronized mutation
            await new Promise<void>((resolve) => {
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).delete(mut.id);
              tx.oncomplete = () => resolve();
            });
          } else if (res.status === 409) {
            // 409 Conflict: Record conflict state and emit event
            const errData = await res.json().catch(() => ({}));
            mut.status = 'conflict';
            mut.conflictDetails = errData.error || 'Konflik versi data server.';

            await new Promise<void>((resolve) => {
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).put(mut);
              tx.oncomplete = () => resolve();
            });

            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simni-sync-conflict', { detail: { mutation: mut } })
              );
            }
          } else if (res.status >= 400 && res.status < 500) {
            // Client error non-conflict (4xx): discard invalid payload
            await new Promise<void>((resolve) => {
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).delete(mut.id);
              tx.oncomplete = () => resolve();
            });
          } else {
            // Server error 5xx, increment retry
            mut.retryCount++;
            if (mut.retryCount >= 5) {
              mut.status = 'failed';
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).delete(mut.id);
            } else {
              const tx = db.transaction(STORE_NAME, 'readwrite');
              tx.objectStore(STORE_NAME).put(mut);
            }
          }
        } catch {
          // Still disconnected
          break;
        }
      }

      await this.refreshCount();
    } finally {
      this.isProcessing = false;
    }
  }

  public async resolveConflict(mutationId: string, action: 'discard' | 'force'): Promise<void> {
    try {
      const db = await openSIMNIDatabase();
      if (action === 'discard') {
        await new Promise<void>((resolve) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).delete(mutationId);
          tx.oncomplete = () => resolve();
        });
      } else if (action === 'force') {
        const queue = await this.getAll();
        const found = queue.find((m) => m.id === mutationId);
        if (found) {
          found.status = 'pending';
          found.retryCount = 0;
          await new Promise<void>((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(found);
            tx.oncomplete = () => resolve();
          });
          this.processQueue();
        }
      }
      await this.refreshCount();
    } catch (err) {
      console.error('[MutationQueue] Failed to resolve conflict:', err);
    }
  }
}

export const mutationQueue = new IndexedDBMutationQueue();
