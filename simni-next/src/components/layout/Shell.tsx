'use client';

import React, { useEffect, useState } from 'react';
import { DesktopHeader } from './DesktopHeader';
import { MobileHeader } from './MobileHeader';
import { MobileBottomNav } from './MobileBottomNav';
import { NavigationDrawer } from './NavigationDrawer';
import { LoadingBar } from '../ui/LoadingBar';
import { useFirebaseSync } from '@/hooks/useFirebaseSync';
import { mutationQueue } from '@/lib/sync/mutation-queue';
import { getFirebaseClient } from '@/lib/firebase/client';
import { useAppStore } from '@/stores/app-store';

export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Activate Realtime Sync on App Shell Mount
  useFirebaseSync();

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || typeof window === 'undefined') return;

    let cancelled = false;
    const verifyAndResumeQueue = async () => {
      try {
        const res = await fetch('/api/auth/session', { method: 'GET', cache: 'no-store' });
        if (cancelled) return;

        if (res.ok) {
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
              }
              await mutationQueue.retryAll();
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
  }, []);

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
    </div>
  );
};
