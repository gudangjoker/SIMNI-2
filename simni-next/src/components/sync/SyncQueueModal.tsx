'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { mutationQueue, QueuedMutation, isSameUserUid } from '@/lib/sync/mutation-queue';
import { useSyncStore } from '@/stores/sync-store';
import { useAppStore } from '@/stores/app-store';
import { secureLogout } from '@/lib/auth/secure-logout';
import { RefreshCw, Trash2, AlertCircle, CheckCircle, Clock, ShieldAlert, AlertTriangle, LogOut } from 'lucide-react';

interface SyncQueueModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SyncQueueModal: React.FC<SyncQueueModalProps> = ({ isOpen, onClose }) => {
  const [mutations, setMutations] = useState<QueuedMutation[]>([]);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const currentUser = useAppStore((s) => s.currentUser);
  const isSyncing = useSyncStore((state) => state.isSyncing);
  const pendingCount = useSyncStore((state) => state.pendingCount);
  const failedCount = useSyncStore((state) => state.failedCount);
  const conflictCount = useSyncStore((state) => state.conflictCount);
  const authRequiredCount = useSyncStore((state) => state.authRequiredCount);

  const filterVisibleItems = (items: QueuedMutation[]) =>
    items.filter((m) => !m.uid || !currentUser?.uid || m.uid === currentUser.uid || isSameUserUid(m.uid, currentUser.uid));

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchQueue = () => {
      mutationQueue
        .getAll()
        .then((items) => {
          if (!isMounted) return;
          const visible = items.filter(
            (m) => !m.uid || !currentUser?.uid || m.uid === currentUser.uid || isSameUserUid(m.uid, currentUser.uid)
          );
          visible.sort((a, b) => a.timestamp - b.timestamp);
          setMutations(visible);
          setCurrentTime(Date.now());
        })
        .catch((err) => {
          console.warn('Gagal memuat antrean mutasi:', err);
        });
    };

    fetchQueue();
    const unsub = mutationQueue.subscribe(() => {
      fetchQueue();
    });

    return () => {
      isMounted = false;
      unsub();
    };
  }, [isOpen, currentUser?.uid]);

  const handleRetryOne = async (id: string) => {
    setLoading(true);
    try {
      await mutationQueue.retryMutation(id);
      const items = filterVisibleItems(await mutationQueue.getAll());
      items.sort((a, b) => a.timestamp - b.timestamp);
      setMutations(items);
      setCurrentTime(Date.now());
    } finally {
      setLoading(false);
    }
  };

  const handleForceConflict = async (id: string) => {
    setLoading(true);
    try {
      await mutationQueue.resolveConflict(id, 'force');
      const items = filterVisibleItems(await mutationQueue.getAll());
      items.sort((a, b) => a.timestamp - b.timestamp);
      setMutations(items);
      setCurrentTime(Date.now());
    } finally {
      setLoading(false);
    }
  };

  const handleDiscardOne = async (id: string) => {
    const confirmed = window.confirm(
      'Apakah Anda yakin ingin membuang perubahan ini secara permanen? Data yang belum tersimpan ke server akan hilang.'
    );
    if (!confirmed) return;

    setLoading(true);
    try {
      await mutationQueue.discardMutation(id);
      const items = filterVisibleItems(await mutationQueue.getAll());
      items.sort((a, b) => a.timestamp - b.timestamp);
      setMutations(items);
      setCurrentTime(Date.now());
    } finally {
      setLoading(false);
    }
  };

  const handleRetryAll = async () => {
    setLoading(true);
    try {
      await mutationQueue.retryAll();
      const items = filterVisibleItems(await mutationQueue.getAll());
      items.sort((a, b) => a.timestamp - b.timestamp);
      setMutations(items);
      setCurrentTime(Date.now());
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: QueuedMutation['status']) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            <Clock className="w-3 h-3" />
            Menunggu
          </span>
        );
      case 'processing':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
            <RefreshCw className="w-3 h-3 animate-spin" />
            Memproses...
          </span>
        );
      case 'auth_required':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300">
            <ShieldAlert className="w-3 h-3" />
            Butuh Login
          </span>
        );
      case 'conflict':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            <AlertTriangle className="w-3 h-3" />
            Konflik Versi
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
            <AlertCircle className="w-3 h-3" />
            Gagal
          </span>
        );
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Antrean Sinkronisasi Data"
      description="Daftar perubahan yang tersimpan di perangkat lokal dan status sinkronisasi ke server."
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Status Counts Overview Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 dark:bg-zinc-800/60 rounded-xl border border-slate-200/80 dark:border-zinc-700/60">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-zinc-300">Status:</span>
            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 font-bold">
              {pendingCount} Menunggu
            </span>
            {authRequiredCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300 font-bold">
                {authRequiredCount} Butuh Login
              </span>
            )}
            {failedCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 font-bold">
                {failedCount} Gagal
              </span>
            )}
            {conflictCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 font-bold">
                {conflictCount} Konflik
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {authRequiredCount > 0 && (
              <button
                onClick={() => void secureLogout()}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Login Ulang
              </button>
            )}
            <button
              onClick={() => void handleRetryAll()}
              disabled={loading || isSyncing || mutations.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-sm transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing || loading ? 'animate-spin' : ''}`} />
              Sinkronkan Semua
            </button>
          </div>
        </div>

        {/* Mutation Items List */}
        {mutations.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-3">
              <CheckCircle className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-200">Semua Data Tersinkronisasi</h4>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 max-w-sm">
              Tidak ada perubahan offline yang tertunda di IndexedDB perangkat ini.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
            {mutations.map((mut) => {
              const dateStr = new Date(mut.timestamp).toLocaleString('id-ID', {
                dateStyle: 'short',
                timeStyle: 'medium'
              });
              const isBackoff = Boolean(mut.nextAttemptAt && currentTime > 0 && currentTime < mut.nextAttemptAt);
              const remainingSec = isBackoff ? Math.ceil((mut.nextAttemptAt! - currentTime) / 1000) : 0;

              return (
                <div
                  key={mut.id}
                  className="p-3.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl shadow-xs space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-zinc-100">
                          {mut.method} {mut.endpoint}
                        </span>
                        {getStatusBadge(mut.status)}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Dibuat: {dateStr} {mut.uid ? `• UID: ${mut.uid}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {mut.status === 'conflict' && (
                        <button
                          onClick={() => void handleForceConflict(mut.id)}
                          disabled={loading || isSyncing}
                          className="px-2.5 py-1 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition-colors cursor-pointer"
                          title="Paksa simpan versi perangkat ke server"
                        >
                          Paksa Simpan (Force)
                        </button>
                      )}
                      <button
                        onClick={() => void handleRetryOne(mut.id)}
                        disabled={loading || isSyncing}
                        className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200 transition-colors"
                        title="Coba sinkronkan sekarang"
                      >
                        Coba Lagi
                      </button>
                      <button
                        onClick={() => void handleDiscardOne(mut.id)}
                        disabled={loading || isSyncing}
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                        title="Buang perubahan permanen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {mut.errorMessage && (
                    <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/40 text-[11px] text-rose-800 dark:text-rose-300">
                      <strong>Keterangan:</strong> {mut.errorMessage}
                    </div>
                  )}

                  {mut.conflictDetails && (
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 text-[11px] text-amber-800 dark:text-amber-300">
                      <strong>Konflik:</strong> {mut.conflictDetails}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 dark:text-zinc-500 pt-0.5">
                    {mut.retryCount > 0 && <span>Percobaan: {mut.retryCount}x</span>}
                    {isBackoff && (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        Percobaan berikutnya dalam {remainingSec} detik
                      </span>
                    )}
                    <span className="font-mono truncate max-w-xs">{mut.id}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
