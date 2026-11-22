import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';
import { useSyncStore } from '@/stores/sync-store';

export type MutationStatus = 'pending' | 'processing' | 'conflict' | 'failed' | 'auth_required';

export interface QueuedMutation {
  id: string;
  endpoint: string;
  method: 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  payload: unknown;
  timestamp: number;
  retryCount: number;
  status: MutationStatus;
  conflictDetails?: string;
  conflictData?: unknown;
  uid?: string;
  errorMessage?: string;
  nextAttemptAt?: number;
  entityKey?: string;
}

const STORE_NAME = STORES.MUTATIONS;

export function calculateBackoffDelay(retryCount: number): number {
  // Exponential backoff: 2s, 4s, 8s, 16s, 32s, 64s, 128s, 256s, max 300s (5 minutes)
  const baseDelayMs = Math.min(300_000, 2000 * Math.pow(2, Math.min(Math.max(0, retryCount - 1), 8)));
  // Jitter factor +/- 20%
  const jitterFactor = 0.8 + Math.random() * 0.4;
  return Math.round(baseDelayMs * jitterFactor);
}

export function getEntityKey(endpoint: string, payload: unknown): string {
  if (typeof payload === 'object' && payload !== null) {
    const p = payload as Record<string, unknown>;
    if (typeof p.id === 'string') return `${endpoint}:${p.id}`;
    if (typeof p.noteKey === 'string') return `${endpoint}:${p.noteKey}`;
    if (typeof p.tpId === 'string') return `${endpoint}:${p.tpId}`;
    if (typeof p.key === 'string') return `${endpoint}:${p.key}`;
    if (typeof p.proposalId === 'string') return `${endpoint}:${p.proposalId}`;
    if (typeof p.nisn === 'string') return `${endpoint}:${p.nisn}`;
    if (typeof p.mutationId === 'string') return `${endpoint}:${p.mutationId}`;
    if (p.proposal && typeof (p.proposal as Record<string, unknown>).id === 'string') {
      return `${endpoint}:${(p.proposal as Record<string, unknown>).id}`;
    }
    if (p.record && typeof (p.record as Record<string, unknown>).id === 'string') {
      return `${endpoint}:${(p.record as Record<string, unknown>).id}`;
    }
    if (p.record && typeof (p.record as Record<string, unknown>).nisn === 'string') {
      return `${endpoint}:${(p.record as Record<string, unknown>).nisn}`;
    }
    if (p.student && typeof (p.student as Record<string, unknown>).NISN === 'string') {
      return `${endpoint}:${(p.student as Record<string, unknown>).NISN}`;
    }
    if (p.note && typeof p.note === 'object') {
      const noteObj = p.note as Record<string, unknown>;
      const noteId =
        noteObj.id ??
        noteObj.ID_Catatan ??
        (typeof noteObj.Tanggal === 'string' && typeof noteObj.NISN === 'string'
          ? `${noteObj.Tanggal}_${noteObj.NISN}`
          : undefined);
      if (typeof noteId === 'string') return `${endpoint}:${noteId}`;
    }
    if (p.entry && typeof p.entry === 'object') {
      const entryObj = p.entry as Record<string, unknown>;
      const entryId =
        entryObj.ID_Jurnal ??
        entryObj.id ??
        (typeof entryObj.Tanggal === 'string' && typeof entryObj.Jam_Ke === 'string' && typeof entryObj.Kelas === 'string'
          ? `JRN_${entryObj.Tanggal}_${entryObj.Jam_Ke}_${entryObj.Kelas}`
          : undefined);
      if (typeof entryId === 'string') return `${endpoint}:${entryId}`;
    }
    if (typeof p.classId === 'string' && typeof p.academicYear === 'string') {
      return `${endpoint}:${p.classId}:${p.academicYear}`;
    }
  }
  return endpoint;
}

export function isSameUserUid(uidA?: string, uidB?: string): boolean {
  if (!uidA || !uidB) return false;
  if (uidA === uidB) return true;
  const superuserAliases = new Set(['USR_001', 'aKyL89bhK0VPsZr6xmmEwzZFCZZ2']);
  if (superuserAliases.has(uidA) && superuserAliases.has(uidB)) return true;
  return false;
}

export function getCurrentUserUid(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = localStorage.getItem('simni_current_user');
    if (raw) {
      const parsed = JSON.parse(raw) as { uid?: string };
      if (parsed && typeof parsed.uid === 'string') return parsed.uid;
    }
  } catch {
    // fallback
  }
  return undefined;
}

export class IndexedDBMutationQueue {
  private isProcessing = false;
  private listeners: Array<() => void> = [];
  private pendingCount = 0;
  private currentUid?: string = getCurrentUserUid();
  private inFlightIds = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      void this.refreshCount();
      window.addEventListener('online', () => {
        console.log('[MutationQueue] Koneksi online terdeteksi, memproses antrean...');
        void this.processQueue();
      });
      window.addEventListener('simni-user-logged-in', ((e: CustomEvent<{ uid?: string }>) => {
        if (e.detail?.uid) {
          void this.onUserLogin(e.detail.uid);
        }
      }) as EventListener);
    }
  }

  private scheduleRetry(delayMs: number): void {
    if (typeof window === 'undefined') return;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
    }
    const safeDelay = Math.max(100, delayMs);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void this.processQueue();
      }
    }, safeDelay);
    (this.retryTimer as unknown as { unref?: () => void })?.unref?.();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  public getPendingCount(): number {
    return this.pendingCount;
  }

  public async getCounts(): Promise<{
    pending: number;
    failed: number;
    conflict: number;
    authRequired: number;
    total: number;
  }> {
    const items = await this.getAll();
    let pending = 0;
    let failed = 0;
    let conflict = 0;
    let authRequired = 0;

    for (const item of items) {
      if (item.status === 'auth_required') authRequired++;
      else if (item.status === 'conflict') conflict++;
      else if (item.status === 'failed') failed++;
      else pending++;
    }

    return {
      pending,
      failed,
      conflict,
      authRequired,
      total: items.length
    };
  }

  public async refreshCount(): Promise<number> {
    try {
      const counts = await this.getCounts();
      this.pendingCount = counts.pending;
      if (typeof window !== 'undefined') {
        useSyncStore.getState().setQueueCounts({
          pending: counts.pending,
          failed: counts.failed,
          conflict: counts.conflict,
          authRequired: counts.authRequired
        });
      }
      this.notify();
      return counts.total;
    } catch {
      return 0;
    }
  }

  private updateIsSyncing(isSyncing: boolean): void {
    if (typeof window !== 'undefined') {
      useSyncStore.getState().setIsSyncing(isSyncing);
    }
  }

  public emitNotification(message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info'): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('simni-sync-notification', {
          detail: { message, type, timestamp: Date.now() }
        })
      );
    }
  }

  public async getAll(): Promise<QueuedMutation[]> {
    try {
      const db = await openSIMNIDatabase();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as QueuedMutation[]) || []);
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  private async saveToDb(mutation: QueuedMutation): Promise<void> {
    if (mutation.status === 'pending' && mutation.nextAttemptAt && mutation.nextAttemptAt > Date.now()) {
      this.scheduleRetry(mutation.nextAttemptAt - Date.now());
    }
    const db = await openSIMNIDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(mutation);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private async deleteFromDb(id: string): Promise<void> {
    const db = await openSIMNIDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Enqueue mutation: ALWAYS writes to IndexedDB first before dispatch.
   * Only deletes from IndexedDB upon HTTP 200/2xx OK response.
   */
  public async enqueue(
    endpoint: string,
    method: 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    payload: unknown,
    uid?: string
  ): Promise<boolean> {
    const senderUid = uid || this.currentUid || getCurrentUserUid();
    const mutationId = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const entityKey = getEntityKey(endpoint, payload);

    const mutation: QueuedMutation = {
      id: mutationId,
      endpoint,
      method,
      payload,
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
      uid: senderUid,
      entityKey
    };

    this.inFlightIds.add(mutationId);
    try {
      // 1. ALWAYS persist mutation to IndexedDB FIRST (fail-closed integrity)
      let savedToDb = false;
      try {
        await this.saveToDb(mutation);
        savedToDb = true;
        await this.refreshCount();
      } catch (dbErr) {
        console.error('[MutationQueue] Gagal menyimpan ke IndexedDB:', dbErr);
      }

      // 2. If online, attempt direct dispatch with Idempotency Key header
      let directSynced = false;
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
            directSynced = true;
            // Delete from IndexedDB ONLY after OK response
            if (savedToDb) {
              await this.deleteFromDb(mutationId);
              await this.refreshCount();
            }
            this.emitNotification('Tersimpan di server', 'success');
            return true;
          }

          // Direct dispatch returned non-OK status:
          if (res.status === 401 || res.status === 403) {
            mutation.status = 'auth_required';
            mutation.errorMessage = `Sesi berakhir atau tidak berizin (HTTP ${res.status}). Login ulang untuk sinkronisasi.`;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simni-auth-required', { detail: { mutation, status: res.status } })
              );
            }
            this.emitNotification('Sesi berakhir, login ulang untuk melanjutkan sinkronisasi', 'warning');
          } else if (res.status === 409) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            mutation.status = 'conflict';
            mutation.conflictDetails = errData.error || 'Konflik versi data.';
            mutation.conflictData = errData;
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simni-sync-conflict', { detail: { mutation } })
              );
            }
            this.emitNotification('Konflik versi data server terdeteksi', 'warning');
          } else if (res.status === 400 || res.status === 404 || res.status === 422) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
            mutation.status = 'failed';
            mutation.errorMessage = errData.error || errData.message || `Permintaan ditolak server (HTTP ${res.status})`;
            this.emitNotification('Tersimpan di perangkat, tinjau di antrean sinkronisasi', 'warning');
          } else {
            // 5xx Server Error or unhandled response
            mutation.retryCount = 1;
            const delay = calculateBackoffDelay(1);
            mutation.nextAttemptAt = Date.now() + delay;
            mutation.errorMessage = `Server bermasalah (HTTP ${res.status}). Akan dicoba ulang otomatis.`;
            this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
          }

          // Update IndexedDB record with error/status details without deleting
          if (savedToDb) {
            await this.saveToDb(mutation);
            await this.refreshCount();
          }
        } catch (err) {
          console.warn(`[MutationQueue] Direct dispatch failed, queuing to IndexedDB: ${endpoint}`, err);
          mutation.retryCount = 1;
          const delay = calculateBackoffDelay(1);
          mutation.nextAttemptAt = Date.now() + delay;
          mutation.errorMessage = 'Jaringan terputus saat pengiriman. Akan dicoba ulang otomatis.';
          if (savedToDb) {
            await this.saveToDb(mutation);
            await this.refreshCount();
          }
          this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
        }
      } else {
        this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
      }

      // Return false ONLY when IndexedDB failed AND direct dispatch failed
      if (!savedToDb && !directSynced) {
        return false;
      }

      return true;
    } finally {
      this.inFlightIds.delete(mutationId);
    }
  }

  /**
   * Submit mutation: Enqueues and attempts immediate delivery, returning status ('saved' | 'pending' | 'rejected').
   * Used by client repository writes to replace direct RTDB client SDK writes.
   */
  public async submit(
    endpoint: string,
    method: 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    payload: unknown
  ): Promise<{ status: 'saved' | 'pending' | 'rejected'; error?: string }> {
    const senderUid = this.currentUid || getCurrentUserUid();
    const mutationId = `mut_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const entityKey = getEntityKey(endpoint, payload);

    const mutation: QueuedMutation = {
      id: mutationId,
      endpoint,
      method,
      payload,
      timestamp: Date.now(),
      retryCount: 0,
      status: 'pending',
      uid: senderUid,
      entityKey
    };

    this.inFlightIds.add(mutationId);
    try {
      // 1. Simpan ke IndexedDB
      let savedToDb = false;
      try {
        await this.saveToDb(mutation);
        savedToDb = true;
        await this.refreshCount();
      } catch (dbErr) {
        console.error('[MutationQueue] Gagal menyimpan ke IndexedDB:', dbErr);
      }

      const isOnline = typeof navigator !== 'undefined' && navigator.onLine;

      // Jika IndexedDB gagal DAN offline -> 'rejected' dengan error "Penyimpanan perangkat gagal"
      if (!savedToDb && !isOnline) {
        return { status: 'rejected', error: 'Penyimpanan perangkat gagal' };
      }

      // Jika offline: tersimpan di IndexedDB, return {status:'pending'}
      if (!isOnline) {
        this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
        return { status: 'pending' };
      }

      // Jika online: fetch dengan header x-mutation-id
      try {
        const res = await fetch(endpoint, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'x-mutation-id': mutationId
          },
          body: payload !== undefined ? JSON.stringify(payload) : undefined
        });

        if (res.ok) {
          // res.ok -> hapus dari IndexedDB, return {status:'saved'}
          if (savedToDb) {
            await this.deleteFromDb(mutationId);
            await this.refreshCount();
          }
          this.emitNotification('Tersimpan di server', 'success');
          return { status: 'saved' };
        }

        if (res.status === 400 || res.status === 404 || res.status === 422) {
          // 400/404/422 -> pesan ditampilkan langsung ke pengguna; mutasi dihapus dari antrean agar tidak dikirim ulang otomatis
          const errData = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
          const serverMsg = errData.error || errData.message || `Permintaan ditolak server (HTTP ${res.status})`;
          if (savedToDb) {
            await this.deleteFromDb(mutationId);
            await this.refreshCount();
          }
          return { status: 'rejected', error: serverMsg };
        }

        if (res.status === 401 || res.status === 403) {
          // 401/403 -> status 'auth_required' (tetap tersimpan), return {status:'pending', error:'Sesi berakhir...'}
          const authMsg = `Sesi berakhir atau tidak berizin (HTTP ${res.status}). Silakan login ulang.`;
          mutation.status = 'auth_required';
          mutation.errorMessage = authMsg;
          if (savedToDb) {
            await this.saveToDb(mutation);
            await this.refreshCount();
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('simni-auth-required', { detail: { mutation, status: res.status } })
            );
          }
          this.emitNotification('Sesi berakhir, login ulang untuk melanjutkan sinkronisasi', 'warning');
          return { status: 'pending', error: authMsg };
        }

        if (res.status === 409) {
          // 409 -> 'conflict' (tetap tersimpan), return {status:'rejected', error: pesan server}
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          const conflictMsg = errData.error || 'Konflik versi data server.';
          mutation.status = 'conflict';
          mutation.conflictDetails = conflictMsg;
          mutation.conflictData = errData;
          if (savedToDb) {
            await this.saveToDb(mutation);
            await this.refreshCount();
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('simni-sync-conflict', { detail: { mutation } })
            );
          }
          this.emitNotification('Konflik versi data server terdeteksi', 'warning');
          return { status: 'rejected', error: conflictMsg };
        }

        // 5xx -> jadwalkan backoff (sama seperti enqueue), return {status:'pending'}
        mutation.retryCount = 1;
        const delay = calculateBackoffDelay(1);
        mutation.nextAttemptAt = Date.now() + delay;
        const errorMsg = `Server bermasalah (HTTP ${res.status}). Akan dicoba ulang otomatis.`;
        mutation.errorMessage = errorMsg;
        if (savedToDb) {
          await this.saveToDb(mutation);
          await this.refreshCount();
        }
        this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
        return { status: 'pending', error: errorMsg };
      } catch (networkErr) {
        // Jaringan -> jadwalkan backoff, return {status:'pending'}
        console.warn(`[MutationQueue] Submit network error, queuing: ${endpoint}`, networkErr);
        mutation.retryCount = 1;
        const delay = calculateBackoffDelay(1);
        mutation.nextAttemptAt = Date.now() + delay;
        mutation.errorMessage = 'Jaringan terputus saat pengiriman. Akan dicoba ulang otomatis.';
        if (savedToDb) {
          await this.saveToDb(mutation);
          await this.refreshCount();
        }
        this.emitNotification('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
        return { status: 'pending', error: 'Koneksi jaringan terputus. Data disimpan di perangkat.' };
      }
    } finally {
      this.inFlightIds.delete(mutationId);
    }
  }

  /**
   * Process queue: Strictly FIFO per endpoint+entity.
   * Preserves records on failure; never deletes except on HTTP 2xx or explicit user discard.
   */
  public async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    this.isProcessing = true;
    this.updateIsSyncing(true);

    try {
      const queue = await this.getAll();
      if (queue.length === 0) return;

      // Sort strictly FIFO (oldest timestamp first)
      queue.sort((a, b) => a.timestamp - b.timestamp);

      const currentUid = this.currentUid || getCurrentUserUid();
      if (currentUid) {
        this.currentUid = currentUid;
      }
      const blockedEntities = new Set<string>();

      for (const mut of queue) {
        const entityKey = mut.entityKey || getEntityKey(mut.endpoint, mut.payload);

        // Skip any mutation currently in-flight via direct enqueue/submit
        if (this.inFlightIds.has(mut.id)) {
          blockedEntities.add(entityKey);
          continue;
        }

        // FIFO enforcement: if earlier mutation for this entity failed/unresolved, skip subsequent
        if (blockedEntities.has(entityKey)) {
          continue;
        }

        // Cross-user isolation guard: never replay User A's mutation under User B
        if (currentUid && mut.uid && !isSameUserUid(mut.uid, currentUid)) {
          mut.status = 'failed';
          mut.errorMessage = `Dibuat oleh pengguna (${mut.uid}), tetapi saat ini login sebagai (${currentUid}). Perlu konfirmasi pengguna sebelum membuang.`;
          await this.saveToDb(mut);
          blockedEntities.add(entityKey);
          continue;
        }

        // Handle auth_required
        if (mut.status === 'auth_required') {
          if (currentUid && (!mut.uid || isSameUserUid(currentUid, mut.uid))) {
            // Re-logged in by SAME user -> resume!
            mut.status = 'pending';
            mut.uid = currentUid;
            mut.errorMessage = undefined;
            await this.saveToDb(mut);
          } else {
            // Still unauthenticated -> pause entire queue!
            blockedEntities.add(entityKey);
            break;
          }
        }

        // Skip unresolved conflicts
        if (mut.status === 'conflict') {
          blockedEntities.add(entityKey);
          continue;
        }

        // Skip failed items awaiting user review
        if (mut.status === 'failed') {
          blockedEntities.add(entityKey);
          continue;
        }

        // Respect exponential backoff delay
        if (mut.nextAttemptAt && Date.now() < mut.nextAttemptAt) {
          this.scheduleRetry(mut.nextAttemptAt - Date.now());
          blockedEntities.add(entityKey);
          continue;
        }

        this.inFlightIds.add(mut.id);
        mut.status = 'processing';
        await this.saveToDb(mut);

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
            // 200 OK: ONLY place in processQueue where mutation is deleted
            await this.deleteFromDb(mut.id);
          } else if (res.status === 401 || res.status === 403) {
            // 401/403: auth_required, DO NOT delete, pause queue, dispatch event
            mut.status = 'auth_required';
            mut.errorMessage = `Sesi kedaluwarsa atau tidak berizin (HTTP ${res.status}). Login ulang untuk melanjutkan sinkronisasi.`;
            await this.saveToDb(mut);

            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simni-auth-required', { detail: { mutation: mut, status: res.status } })
              );
            }
            this.emitNotification('Sesi berakhir, login ulang untuk melanjutkan sinkronisasi', 'warning');

            blockedEntities.add(entityKey);
            break; // Stop queue processing on authentication failure
          } else if (res.status === 409) {
            // 409 Conflict: DO NOT delete, record conflict details
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            mut.status = 'conflict';
            mut.conflictDetails = errData.error || 'Konflik versi data server.';
            mut.conflictData = errData;
            await this.saveToDb(mut);

            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('simni-sync-conflict', { detail: { mutation: mut } })
              );
            }
            this.emitNotification('Konflik versi terdeteksi', 'warning');
            blockedEntities.add(entityKey);
          } else if (res.status === 400 || res.status === 404 || res.status === 422) {
            // 400/404/422: Mark failed with server message, KEEP in queue for user review. DO NOT auto-delete!
            const errData = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
            mut.status = 'failed';
            mut.errorMessage = errData.error || errData.message || `Permintaan ditolak server (HTTP ${res.status})`;
            await this.saveToDb(mut);
            blockedEntities.add(entityKey);
          } else {
            // 5xx Server error: exponential backoff + jitter, no deletion
            mut.retryCount++;
            const delay = calculateBackoffDelay(mut.retryCount);
            mut.nextAttemptAt = Date.now() + delay;

            if (mut.retryCount >= 10) {
              mut.status = 'failed';
              mut.errorMessage = `Gagal setelah ${mut.retryCount} percobaan (HTTP ${res.status}). Tetap tersimpan di perangkat.`;
            } else {
              mut.status = 'pending';
              mut.errorMessage = `Gagal coba ke-${mut.retryCount} (HTTP ${res.status}). Mencoba ulang dalam ${Math.round(delay / 1000)} detik.`;
            }

            await this.saveToDb(mut);
            blockedEntities.add(entityKey);
          }
        } catch (netErr) {
          // Network disconnected: calculate backoff, pause queue
          console.warn('[MutationQueue] Network error during processQueue:', netErr);
          mut.retryCount++;
          const delay = calculateBackoffDelay(mut.retryCount);
          mut.nextAttemptAt = Date.now() + delay;

          if (mut.retryCount >= 10) {
            mut.status = 'failed';
            mut.errorMessage = `Gagal setelah ${mut.retryCount} percobaan jaringan. Tetap tersimpan di perangkat.`;
          } else {
            mut.status = 'pending';
            mut.errorMessage = `Jaringan bermasalah. Mencoba ulang dalam ${Math.round(delay / 1000)} detik.`;
          }

          await this.saveToDb(mut);
          blockedEntities.add(entityKey);
          break; // Stop iteration when network drops
        } finally {
          this.inFlightIds.delete(mut.id);
        }
      }

      await this.refreshCount();
    } finally {
      this.isProcessing = false;
      this.updateIsSyncing(false);
    }
  }

  /**
   * Handle re-login: resume mutations if logged in by same user, or mark failed if different user.
   */
  public async onUserLogin(newUid: string): Promise<void> {
    const previousUid = this.currentUid;
    this.currentUid = newUid;
    const queue = await this.getAll();
    let hasResumeable = false;

    for (const mut of queue) {
      if (mut.status === 'auth_required' || mut.status === 'pending') {
        if (mut.uid && !isSameUserUid(mut.uid, newUid)) {
          // Different user! Mark failed with reason and require confirmation before discarding
          mut.status = 'failed';
          mut.errorMessage = `Dibuat oleh pengguna (${mut.uid}), tetapi saat ini login sebagai (${newUid}). Perlu konfirmasi pengguna sebelum membuang.`;
          await this.saveToDb(mut);
        } else if (
          !mut.uid &&
          (mut.status !== 'pending' || (previousUid && !isSameUserUid(previousUid, newUid)))
        ) {
          mut.status = 'failed';
          mut.errorMessage = `Mutasi tanpa pemilik tidak dapat dilanjutkan otomatis saat berganti akun ke (${newUid}). Perlu konfirmasi pengguna.`;
          await this.saveToDb(mut);
        } else {
          // Same user (or unassigned pending mutation with no conflicting previous user) -> resume queue
          mut.status = 'pending';
          mut.errorMessage = undefined;
          mut.uid = newUid;
          await this.saveToDb(mut);
          hasResumeable = true;
        }
      }
    }

    await this.refreshCount();

    if (hasResumeable && typeof navigator !== 'undefined' && navigator.onLine) {
      console.log('[MutationQueue] Login ulang terverifikasi, memproses antrean...');
      void this.processQueue();
    }
  }

  /**
   * Retry single mutation.
   */
  public async retryMutation(mutationId: string): Promise<void> {
    try {
      const currentUid = this.currentUid || getCurrentUserUid();
      if (currentUid) {
        this.currentUid = currentUid;
      }
      const queue = await this.getAll();
      const target = queue.find((m) => m.id === mutationId);
      if (target) {
        if (this.currentUid && target.uid && !isSameUserUid(target.uid, this.currentUid)) {
          this.emitNotification(
            `Mutasi ini dibuat oleh pengguna (${target.uid}) dan tidak dapat dicoba ulang oleh (${this.currentUid}).`,
            'warning'
          );
          return;
        }
        target.status = 'pending';
        target.retryCount = 0;
        target.nextAttemptAt = 0;
        target.errorMessage = undefined;
        await this.saveToDb(target);
        await this.refreshCount();
        await this.processQueue();
      }
    } catch (err) {
      console.error('[MutationQueue] Gagal mencoba ulang mutasi:', err);
    }
  }

  /**
   * Discard single mutation upon explicit user action.
   */
  public async discardMutation(mutationId: string): Promise<void> {
    try {
      await this.deleteFromDb(mutationId);
      await this.refreshCount();
      this.emitNotification('Perubahan berhasil dibuang dari antrean', 'info');
    } catch (err) {
      console.error('[MutationQueue] Gagal membuang mutasi:', err);
    }
  }

  /**
   * Retry all failed / conflict / auth_required mutations.
   */
  public async retryAll(): Promise<void> {
    try {
      const currentUid = this.currentUid || getCurrentUserUid();
      if (currentUid) {
        this.currentUid = currentUid;
      }
      const queue = await this.getAll();
      for (const target of queue) {
        if (currentUid && target.uid && !isSameUserUid(target.uid, currentUid)) {
          continue;
        }
        if (target.status === 'failed' || target.status === 'conflict' || target.status === 'auth_required') {
          target.status = 'pending';
          target.retryCount = 0;
          target.nextAttemptAt = 0;
          target.errorMessage = undefined;
          await this.saveToDb(target);
        }
      }
      await this.refreshCount();
      await this.processQueue();
    } catch (err) {
      console.error('[MutationQueue] Gagal mencoba ulang semua antrean:', err);
    }
  }

  /**
   * Conflict resolution: user explicit discard or retry.
   */
  public async resolveConflict(mutationId: string, action: 'discard' | 'force'): Promise<void> {
    try {
      if (action === 'discard') {
        await this.discardMutation(mutationId);
      } else if (action === 'force') {
        const currentUid = this.currentUid || getCurrentUserUid();
        if (currentUid) {
          this.currentUid = currentUid;
        }
        const queue = await this.getAll();
        const target = queue.find((m) => m.id === mutationId);
        if (target) {
          if (this.currentUid && target.uid && !isSameUserUid(target.uid, this.currentUid)) {
            this.emitNotification(
              `Mutasi ini dibuat oleh pengguna (${target.uid}) dan tidak dapat dipaksa oleh (${this.currentUid}).`,
              'warning'
            );
            return;
          }
          target.conflictDetails = undefined;
          target.conflictData = undefined;
          if (typeof target.payload === 'object' && target.payload !== null) {
            const nextPayload = { ...(target.payload as Record<string, unknown>) };
            delete nextPayload.expectedVersion;
            delete nextPayload.expectedUpdatedAt;
            nextPayload.forceOverwrite = true;
            target.payload = nextPayload;
          }
          await this.saveToDb(target);
        }
        await this.retryMutation(mutationId);
      }
    } catch (err) {
      console.error('[MutationQueue] Failed to resolve conflict:', err);
    }
  }
}

export const mutationQueue = new IndexedDBMutationQueue();
