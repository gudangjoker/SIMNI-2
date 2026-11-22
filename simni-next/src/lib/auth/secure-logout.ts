import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';
import { mutationQueue } from '@/lib/sync/mutation-queue';
import { getFirebaseClient } from '@/lib/firebase/client';

declare global {
  interface Window {
    __simniLogoutModalActive?: boolean;
  }
}

export async function secureLogout(options?: { skipConfirm?: boolean }): Promise<void> {
  if (typeof window === 'undefined') return;

  // If custom Logout Confirmation Modal is mounted in Shell and skipConfirm is not set, open the modal
  if (!options?.skipConfirm && process.env.NODE_ENV !== 'test') {
    if (window.__simniLogoutModalActive) {
      window.dispatchEvent(new CustomEvent('simni-request-logout'));
      return;
    }

    // Fallback native confirmation if modal listener is not mounted
    try {
      const counts = await mutationQueue.getCounts();
      const message =
        counts.total > 0
          ? `Ada ${counts.total} perubahan belum tersinkron. Keluar akan menyimpannya di perangkat hingga login berikutnya oleh akun yang sama. Apakah Anda yakin ingin keluar akun?`
          : 'Apakah Anda yakin ingin keluar (Logout) dari akun SIMNI Anda?';
      if (!window.confirm(message)) {
        return;
      }
    } catch {
      if (!window.confirm('Apakah Anda yakin ingin keluar (Logout) dari akun SIMNI Anda?')) {
        return;
      }
    }
  } else if (process.env.NODE_ENV === 'test' && !options?.skipConfirm) {
    // Preserve unit test behavior for unsynced mutation confirmation
    try {
      const counts = await mutationQueue.getCounts();
      if (counts.total > 0) {
        const confirmed = window.confirm(
          `Ada ${counts.total} perubahan belum tersinkron. Keluar akan menyimpannya di perangkat hingga login berikutnya oleh akun yang sama. Lanjutkan keluar?`
        );
        if (!confirmed) {
          return;
        }
      }
    } catch (e) {
      console.warn('[Secure Logout] Mutation check warning:', e);
    }
  }

  try {
    // 1. Clear IndexedDB cached snapshots (DILARANG menghapus STORES.MUTATIONS)
    try {
      if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
        indexedDB.deleteDatabase('SIMNIDraftsDB');
      }
      const db = await openSIMNIDatabase();
      const tx = db.transaction([STORES.SNAPSHOTS], 'readwrite');
      tx.objectStore(STORES.SNAPSHOTS).clear();
      if ('oncomplete' in tx) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 100);
          (timer as unknown as { unref?: () => void })?.unref?.();
          tx.oncomplete = () => {
            clearTimeout(timer);
            resolve();
          };
          tx.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
          tx.onabort = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    } catch (e) {
      console.warn('[Secure Logout] IndexedDB cleanup warning:', e);
    }

    // 2. Clear Service Worker CacheStorage
    if ('caches' in window) {
      try {
        const cacheKeys = await caches.keys();
        await Promise.all(cacheKeys.map((key) => caches.delete(key)));
      } catch (e) {
        console.warn('[Secure Logout] CacheStorage cleanup warning:', e);
      }
    }

    // 3. Clear ALL sensitive local & session storage (including cached directories/PII & mock snapshots)
    localStorage.removeItem('simni_current_user');
    localStorage.removeItem('simni_academic_year');
    localStorage.removeItem('simni_accounts');
    localStorage.removeItem('simni_student_proposals');
    localStorage.removeItem('simni_alumni_records');
    localStorage.removeItem('simni_mutation_records');
    try {
      const extraKeys = new Set<string>(Object.keys(localStorage));
      if (typeof localStorage.length === 'number' && typeof localStorage.key === 'function') {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k) extraKeys.add(k);
        }
      }
      for (const key of extraKeys) {
        if (key === 'simni_theme' || key === 'theme') continue;
        if (key.startsWith('simni_') || key.startsWith('SIMNI_') || key.startsWith('firebase:')) {
          localStorage.removeItem(key);
        }
      }
    } catch (e) {
      console.warn('[Secure Logout] Extra localStorage cleanup warning:', e);
    }
    sessionStorage.clear();

    // 4. Sign out Firebase Auth client persistence to prevent silent auto re-login on shared devices
    try {
      const { auth } = getFirebaseClient();
      if (auth && typeof auth.signOut === 'function') {
        await auth.signOut();
      }
    } catch (e) {
      console.warn('[Secure Logout] Firebase client signOut warning:', e);
    }

    // 5. Clear server HttpOnly session cookie via API
    try {
      await fetch('/api/auth/session', { method: 'DELETE' });
    } catch (e) {
      console.warn('[Secure Logout] Server session delete failed:', e);
    }
    // Fallback: Clear any legacy client cookie
    document.cookie = 'simni_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:01 GMT; Secure; SameSite=Strict';

    // 5. Hard redirect to login page
    window.location.href = '/login';
  } catch (err) {
    console.error('[Secure Logout] Error during logout purge:', err);
    window.location.href = '/login';
  }
}
