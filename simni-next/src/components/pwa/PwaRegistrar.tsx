'use client';

import { useEffect } from 'react';

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Minta izin penyimpanan persisten agar browser tidak menghapus IndexedDB
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage
        .persist()
        .then((persisted) => {
          if (persisted) {
            console.log('[SIMNI PWA] Penyimpanan IndexedDB persisten aktif.');
          } else {
            console.log('[SIMNI PWA] Penyimpanan IndexedDB dalam kuota standar browser.');
          }
        })
        .catch((err) => {
          console.warn('[SIMNI PWA] Gagal meminta penyimpanan persisten:', err);
        });
    }

    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      const registerSw = () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((registration) => {
            console.log('[SIMNI PWA] Service Worker terdaftar dengan scope:', registration.scope);
          })
          .catch((err) => {
            console.warn('[SIMNI PWA] Registrasi Service Worker gagal:', err);
          });
      };

      if (document.readyState === 'complete') {
        registerSw();
      } else {
        window.addEventListener('load', registerSw);
        return () => {
          window.removeEventListener('load', registerSw);
        };
      }
    }
  }, []);

  return null;
}
