'use client';

import React, { useEffect } from 'react';
import { Menu, LogOut, CheckCircle, AlertCircle, RefreshCw, Lock, UserCheck } from 'lucide-react';
import { useAppStore } from '@/stores/app-store';
import { useSyncStore } from '@/stores/sync-store';
import { ThemeToggle } from '../ui/ThemeToggle';
import { ClassId } from '@/types/auth';
import { canChangeClass, PRESET_ACCOUNTS } from '@/lib/auth/access-policy';
import { secureLogout } from '@/lib/auth/secure-logout';

const CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'];

export const DesktopHeader: React.FC<{ onOpenDrawer: () => void }> = ({ onOpenDrawer }) => {
  const activeKelas = useAppStore((state) => state.activeKelas);
  const setActiveKelas = useAppStore((state) => state.setActiveKelas);
  const currentUser = useAppStore((state) => state.currentUser);
  const setCurrentUser = useAppStore((state) => state.setCurrentUser);
  const accounts = useAppStore((state) => state.accounts);
  const initSessionFromStorage = useAppStore((state) => state.initSessionFromStorage);
  const settings = useAppStore((state) => state.pengaturan);

  const health = useSyncStore((state) => state.health);
  const isConnected = useSyncStore((state) => state.isConnected);

  useEffect(() => {
    initSessionFromStorage();
  }, [initSessionFromStorage]);

  const syncIcons = {
    loading: <RefreshCw className="w-4 h-4 text-amber-500 animate-spin" />,
    ready: <CheckCircle className="w-4 h-4 text-emerald-500" />,
    partial: <AlertCircle className="w-4 h-4 text-amber-500" />,
    degraded: <AlertCircle className="w-4 h-4 text-rose-500" />,
    failed: <AlertCircle className="w-4 h-4 text-rose-500" />
  };

  const isLocked = !canChangeClass(currentUser?.role || 'superuser');

  return (
    <header className="hidden md:flex items-center justify-between px-6 py-3 bg-white/80 dark:bg-zinc-950/80 backdrop-blur-md border-b border-slate-200/80 dark:border-zinc-800/80 sticky top-0 z-40">
      {/* Sisi Kiri: Menu Drawer & Brand & Kelas */}
      <div className="flex items-center gap-4">
        <button
          onClick={onOpenDrawer}
          className="p-2 rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          aria-label="Buka menu navigasi"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <img
            src="/simni-logo.png"
            alt="SIMNI PRO"
            className="w-8 h-8 rounded-lg object-contain shadow-sm bg-white dark:bg-zinc-900 p-0.5 border border-slate-200/80 dark:border-zinc-800"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-slate-900 dark:text-zinc-100 tracking-tight">SIMNI</span>
              <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 font-extrabold px-1.5 py-0.5 rounded">PRO</span>
            </div>
            <p className="text-[10px] text-slate-500 font-medium truncate max-w-xs">{settings.nama_sekolah}</p>
          </div>
        </div>

        {/* Kelas Selector / Lock Status */}
        <div className="ml-4 pl-4 border-l border-slate-200 dark:border-zinc-800">
          {isLocked ? (
            <div 
              className="flex items-center gap-2 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-lg text-amber-900 dark:text-amber-200 shadow-sm"
              title={`Akses Terkunci: ${currentUser.role === 'superuser' ? `Superuser (Pengampu Kelas ${currentUser.assignedClass})` : `Guru Kelas ${currentUser.assignedClass}`}`}
            >
              <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-extrabold tracking-tight">Kelas {currentUser?.assignedClass || '3A'}</span>
                <span className="text-[9px] font-bold uppercase tracking-wider bg-amber-200/70 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 px-1.5 py-0.2 rounded">
                  Terkunci
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <select
                value={activeKelas}
                onChange={(e) => setActiveKelas(e.target.value as ClassId)}
                className="text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800 px-3 py-1.5 rounded-lg focus:ring-2 focus:ring-emerald-500 cursor-pointer shadow-sm"
              >
                {CLASSES.map((c) => (
                  <option key={c} value={c}>
                    Kelas {c}
                  </option>
                ))}
              </select>
              <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-100/80 dark:bg-emerald-900/40 px-2 py-0.5 rounded-full">
                Guru Mapel ({currentUser?.subject || 'Semua Kelas'})
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Sisi Kanan: Akun Switcher, Status Sinkronisasi, Tema, Profil */}
      <div className="flex items-center gap-3">
        {/* Quick Role / Preset Account Switcher */}
        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg">
          <UserCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <select
            value={currentUser?.uid || (accounts[0]?.uid ?? 'USR_001')}
            onChange={(e) => {
              const selected = accounts.find((acc) => acc.uid === e.target.value);
              if (selected) {
                setCurrentUser(selected);
              }
            }}
            className="text-xs font-bold bg-transparent text-slate-800 dark:text-zinc-200 border-0 focus:ring-0 cursor-pointer pr-1"
          >
            {accounts.map((acc) => (
              <option key={acc.uid} value={acc.uid} className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-200">
                {acc.name} ({acc.role === 'superuser' ? `Superuser ${acc.assignedClass}` : acc.role === 'guru_kelas' ? `Wali ${acc.assignedClass}` : `Mapel ${acc.subject}`})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-zinc-900 border border-slate-200/60 dark:border-zinc-800 text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
          {isConnected ? syncIcons[health] : <AlertCircle className="w-4 h-4 text-rose-500" />}
          <span>{isConnected ? health.toUpperCase() : 'OFFLINE'}</span>
        </div>

        <ThemeToggle />

        <button
          onClick={() => {
            void secureLogout();
          }}
          className="p-2 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
          title="Keluar Akun"
        >
          <LogOut className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
};
