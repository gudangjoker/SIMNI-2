'use client';

import { WifiOff, RefreshCw } from 'lucide-react';

export default function OfflinePage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-black flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-8 text-center shadow-lg space-y-6">
        <div className="w-16 h-16 bg-amber-50 dark:bg-amber-950/40 text-amber-500 rounded-2xl flex items-center justify-center mx-auto">
          <WifiOff className="w-8 h-8" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-zinc-100">Sedang Mode Luring (Offline)</h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-2">
            SIMNI PRO tetap dapat digunakan tanpa internet. Seluruh data nilai dan presensi yang Anda input akan disimpan di IndexedDB lokal dan disinkronkan otomatis saat kembali daring.
          </p>
        </div>
        <button
          onClick={() => window.location.reload()}
          className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition"
        >
          <RefreshCw className="w-4 h-4" /> Coba Sambungkan Lagi
        </button>
      </div>
    </div>
  );
}
