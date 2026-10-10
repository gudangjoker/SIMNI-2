'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[SIMNI Global Fatal Error Boundary]:', error);
  }, [error]);

  return (
    <html lang="id">
      <body className="min-h-screen bg-slate-900 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-800 border border-slate-700 rounded-3xl p-8 text-center shadow-2xl space-y-6">
          <div className="w-16 h-16 bg-rose-500/20 text-rose-400 rounded-2xl flex items-center justify-center mx-auto text-2xl font-bold">
            ??
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Terjadi Kesalahan Sistem</h1>
            <p className="text-sm text-slate-400 mt-2">
              Aplikasi mengalami gangguan fatal pada komponen utama. Data draf lokal Anda di IndexedDB tetap aman.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => reset()}
              className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-sm font-semibold transition"
            >
              Coba Pulihkan Sesi
            </button>
            <button
              onClick={() => window.location.href = '/dashboard'}
              className="w-full py-2.5 px-4 bg-slate-700 hover:bg-slate-600 text-slate-300 rounded-xl text-xs font-medium transition"
            >
              Kembali ke Beranda
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
