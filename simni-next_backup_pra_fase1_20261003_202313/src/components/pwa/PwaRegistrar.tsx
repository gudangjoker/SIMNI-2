'use client';

import { useEffect } from 'react';

export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((registration) => {
            console.log('[SIMNI PWA] Service Worker terdaftar dengan scope:', registration.scope);
          })
          .catch((err) => {
            console.warn('[SIMNI PWA] Registrasi Service Worker gagal:', err);
          });
      });
    }
  }, []);

  return null;
}
