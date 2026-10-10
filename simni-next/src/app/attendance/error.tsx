'use client';

import { useEffect } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default function SegmentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[SIMNI attendance Segment Error]:', error);
  }, [error]);

  return (
    <div className="p-8 my-6 bg-white dark:bg-zinc-900 border border-red-200 dark:border-red-950/50 rounded-2xl text-center space-y-4 shadow-sm">
      <div className="w-12 h-12 bg-red-50 dark:bg-red-950/30 text-red-500 rounded-xl flex items-center justify-center mx-auto">
        <AlertCircle className="w-6 h-6" />
      </div>
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100">Gagal Memuat Modul attendance</h3>
        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
          Terjadi kesalahan saat memproses data modul ini. Seluruh data yang tersimpan di IndexedDB tidak terpengaruh.
        </p>
      </div>
      <button
        onClick={() => reset()}
        className="inline-flex items-center gap-1.5 py-2 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition"
      >
        <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang Modul
      </button>
    </div>
  );
}
