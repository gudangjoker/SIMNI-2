import { openSIMNIDatabase, STORES } from '@/lib/cache/idb';

export async function secureLogout(): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    // 1. Clear IndexedDB cached snapshots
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
