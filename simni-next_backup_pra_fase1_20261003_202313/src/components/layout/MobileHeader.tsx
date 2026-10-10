'use client';

import React from 'react';
import { Menu, Lock, RefreshCw, CheckCircle, AlertCircle } from 'lucide-react';
import { useAppStore } from '@/stores/app-store';
import { useSyncStore } from '@/stores/sync-store';
import { ThemeToggle } from '../ui/ThemeToggle';
import { ClassId } from '@/types/auth';
import { canChangeClass } from '@/lib/auth/access-policy';

const CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'];

export const MobileHeader: React.FC<{ onOpenDrawer: () => void }> = ({ onOpenDrawer }) => {
  const activeKelas = useAppStore((state) => state.activeKelas);
  const setActiveKelas = useAppStore((state) => state.setActiveKelas);
  const currentUser = useAppStore((state) => state.currentUser);

  const health = useSyncStore((state) => state.health);
  const isConnected = useSyncStore((state) => state.isConnected);

  const isLocked = !canChangeClass(currentUser?.role || 'superuser');

  return (
    <header className="flex md:hidden items-center justify-between px-3.5 py-2 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-zinc-800 sticky top-0 z-40">
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenDrawer}
          className="p-1.5 rounded-xl text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          aria-label="Buka menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5">
          <img
            src="/simni-logo.png"
            alt="SIMNI PRO"
            className="w-6 h-6 rounded-md object-contain bg-white dark:bg-zinc-900 shadow-xs"
          />
          <span className="text-xs font-black text-slate-900 dark:text-zinc-100 tracking-tight">SIMNI</span>
        </div>

        {isLocked ? (
          <div className="flex items-center gap-1 px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-lg text-amber-900 dark:text-amber-200">
            <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
            <span className="text-[11px] font-black">{currentUser?.assignedClass || '3A'}</span>
          </div>
        ) : (
          <select
            value={activeKelas}
            onChange={(e) => setActiveKelas(e.target.value as ClassId)}
            className="text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-800 px-2 py-0.5 rounded-lg"
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {/* Status Sinkronisasi Realtime Dot */}
        <div 
          className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-900 text-[10px] font-semibold text-slate-500"
          title={isConnected ? `Sinkron: ${health}` : 'Mode Offline (Antrean Aktif)'}
        >
          <span 
            className={`w-2 h-2 rounded-full ${
              !isConnected 
                ? 'bg-rose-500 animate-pulse' 
                : health === 'ready' 
                ? 'bg-emerald-500' 
                : 'bg-amber-500 animate-spin'
            }`} 
          />
          <span className="text-[9px] uppercase font-bold hidden xs:inline">
            {isConnected ? health : 'OFFLINE'}
          </span>
        </div>

        <ThemeToggle />
      </div>
    </header>
  );
};
