import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';
import { mutationQueue } from '@/lib/sync/mutation-queue';

export async function secureLogout(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    // 0. Cek perubahan yang belum tersinkron sebelum logout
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

    // 1. Clear IndexedDB cached snapshots (DILARANG menghapus STORES.MUTATIONS)
    try {
      const db = await openSIMNIDatabase();
      const tx = db.transaction([STORES.SNAPSHOTS], 'readwrite');
      tx.objectStore(STORES.SNAPSHOTS).clear();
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

    // 3. Clear sensitive local & session storage
    localStorage.removeItem('simni_current_user');
    localStorage.removeItem('simni_academic_year');
    sessionStorage.clear();

    // 4. Clear server HttpOnly session cookie via API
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
