'use client';

import React, { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { DesktopHeader } from './DesktopHeader';
import { MobileHeader } from './MobileHeader';
import { MobileBottomNav } from './MobileBottomNav';
import { NavigationDrawer } from './NavigationDrawer';
import { LoadingBar } from '../ui/LoadingBar';
import { Modal } from '../ui/Modal';
import { useFirebaseSync } from '@/hooks/useFirebaseSync';
import { mutationQueue } from '@/lib/sync/mutation-queue';
import { getFirebaseClient } from '@/lib/firebase/client';
import { useAppStore } from '@/stores/app-store';
import { secureLogout } from '@/lib/auth/secure-logout';
import { LogOut, AlertTriangle } from 'lucide-react';

export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const router = useRouter();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [unsyncedCount, setUnsyncedCount] = useState(0);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const currentUser = useAppStore((state) => state.currentUser);
  const pengaturan = useAppStore((state) => state.pengaturan);
  const displayTeacherName = pengaturan?.wali_kelas?.trim() || currentUser?.name || 'Pengguna';

  // Activate Realtime Sync on App Shell Mount
  useFirebaseSync();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.__simniLogoutModalActive = true;

    const handleRequestLogout = async () => {
      try {
        const counts = await mutationQueue.getCounts();
        setUnsyncedCount(counts.total);
      } catch {
        setUnsyncedCount(0);
      }
      setLogoutModalOpen(true);
    };

    window.addEventListener('simni-request-logout', handleRequestLogout);
    return () => {
      window.__simniLogoutModalActive = false;
      window.removeEventListener('simni-request-logout', handleRequestLogout);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || typeof window === 'undefined') return;

    let cancelled = false;
    const verifyAndResumeQueue = async () => {
      try {
        const res = await fetch('/api/auth/session', { method: 'GET', cache: 'no-store' });
        if (cancelled) return;

        if (res.ok) {
          const sessionData = (await res.json().catch(() => null)) as { success?: boolean; data?: typeof currentUser } | null;
          if (!cancelled && sessionData?.success && sessionData.data) {
            useAppStore.getState().setCurrentUser(sessionData.data);
            await mutationQueue.onUserLogin(sessionData.data.uid);
          }
          const counts = await mutationQueue.getCounts();
          if (counts.authRequired > 0 || counts.pending > 0) {
            await mutationQueue.retryAll();
          }
          return;
        }

        if (res.status === 401) {
          const { auth } = getFirebaseClient();
          if (typeof auth.authStateReady === 'function') {
            await auth.authStateReady();
          }
          if (cancelled) return;
          if (auth.currentUser) {
            const idToken = await auth.currentUser.getIdToken();
            const refreshRes = await fetch('/api/auth/session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ idToken })
            });
            if (refreshRes.ok) {
              const refreshData = await refreshRes.json();
              if (refreshData?.data) {
                useAppStore.getState().setCurrentUser(refreshData.data);
                await mutationQueue.onUserLogin(refreshData.data.uid);
              }
              await mutationQueue.retryAll();
              return;
            }
          } else {
            const currentPath = pathname || window.location.pathname;
            if (currentPath !== '/login' && currentPath !== '/register') {
              try {
                localStorage.removeItem('simni_current_user');
              } catch {
                // ignore
              }
              router.replace('/login');
            }
          }
        }
      } catch {
        // Ignore network errors when offline
      }
    };

    void verifyAndResumeQueue();
    return () => {
      cancelled = true;
    };
  }, [pathname, router]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-black text-slate-900 dark:text-zinc-100 flex flex-col font-sans" suppressHydrationWarning>
      <LoadingBar />
      <DesktopHeader onOpenDrawer={() => setDrawerOpen(true)} />
      <MobileHeader onOpenDrawer={() => setDrawerOpen(true)} />
      <NavigationDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />

      <main className="flex-1 p-3 sm:p-4 md:p-8 pb-24 md:pb-8 max-w-7xl w-full mx-auto animate-in fade-in duration-150" suppressHydrationWarning>
        {children}
      </main>

      <MobileBottomNav onOpenDrawer={() => setDrawerOpen(true)} />

      {/* Modal Konfirmasi Keluar Akun (Logout) */}
      <Modal
        isOpen={logoutModalOpen}
        onClose={() => {
          if (!isLoggingOut) setLogoutModalOpen(false);
        }}
        title="Konfirmasi Keluar Akun"
        description="Pastikan pekerjaan Anda telah tersimpan sebelum keluar."
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/60">
            <div className="p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 shrink-0">
              <LogOut className="w-5 h-5" />
            </div>
            <div className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
              Apakah Anda yakin ingin keluar dari sesi akun{' '}
              <strong className="text-slate-900 dark:text-zinc-100">{displayTeacherName}</strong>?
            </div>
          </div>

          {unsyncedCount > 0 && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Terdapat <strong>{unsyncedCount} perubahan</strong> yang belum tersinkron ke server. Perubahan tersebut tetap aman tersimpan di perangkat hingga Anda login kembali.
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800">
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => setLogoutModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-zinc-300 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => {
                setIsLoggingOut(true);
                void secureLogout({ skipConfirm: true });
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-600/20 transition-colors cursor-pointer disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              {isLoggingOut ? 'Mengeluarkan...' : 'Ya, Logout'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
