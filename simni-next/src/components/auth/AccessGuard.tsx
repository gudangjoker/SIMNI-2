'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAppStore } from '@/stores/app-store';
import { isRouteAllowed } from '@/lib/auth/access-policy';
import { ShieldAlert, ArrowLeft, Home } from 'lucide-react';
import Link from 'next/link';

interface AccessGuardProps {
  children: React.ReactNode;
}

const emptySubscribe = () => () => {};

export const AccessGuard: React.FC<AccessGuardProps> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const currentUser = useAppStore((state) => state.currentUser);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const isPublicRoute = ['/login', '/register', '/forgot-password', '/favicon.ico', '/offline'].some((p) => pathname.startsWith(p)) || pathname === '/';

  useEffect(() => {
    if (mounted && !isPublicRoute && !currentUser) {
      router.replace('/login');
    }
  }, [mounted, isPublicRoute, currentUser, router]);

  if (!mounted) {
    return <div className="min-h-screen bg-slate-50 dark:bg-black flex items-center justify-center" />;
  }

  if (isPublicRoute) {
    return <>{children}</>;
  }

  if (!currentUser) {
    return null;
  }

  const role = currentUser.role;
  const allowed = isRouteAllowed(role, pathname);

  if (!allowed) {
    const roleLabel = 
      role === 'superuser' 
        ? 'Superuser' 
        : role === 'kepala_sekolah'
        ? 'Kepala Sekolah'
        : role === 'operator'
        ? 'Operator Tata Usaha'
        : role === 'guru_kelas' 
        ? `Guru Kelas ${currentUser.assignedClass}` 
        : `Guru Mapel (${currentUser.subject || 'Spesialis'})`;

    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-3xl p-8 text-center shadow-xl">
          <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <ShieldAlert className="w-8 h-8" />
          </div>

          <h2 className="text-xl font-black text-slate-900 dark:text-zinc-100 tracking-tight mb-2">
            Akses Dibatasi (403)
          </h2>

          <p className="text-sm text-slate-500 dark:text-zinc-400 mb-6 leading-relaxed">
            Halaman ini tidak tersedia untuk peran Anda saat ini (<strong className="text-slate-800 dark:text-zinc-200">{roleLabel}</strong>). Silakan kembali ke menu yang diizinkan atau hubungi administrator sekolah.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={() => router.back()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Kembali
            </button>
            <Link
              href="/dashboard"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-lg shadow-indigo-600/20 transition-all"
            >
              <Home className="w-4 h-4" />
              Ke Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
