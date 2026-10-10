'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { 
  LayoutDashboard, Users, CalendarCheck, Award, BookOpen, 
  FileText, GraduationCap, FolderGit2, Settings, ShieldCheck, 
  X, Sparkles, User, UserCog, LogOut 
} from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { useAppStore } from '@/stores/app-store';
import { isRouteAllowed } from '@/lib/auth/access-policy';
import { secureLogout } from '@/lib/auth/secure-logout';

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({ isOpen, onClose }) => {
  const pathname = usePathname();
  const currentUser = useAppStore((state) => state.currentUser);
  const pengaturan = useAppStore((state) => state.pengaturan);
  const displayTeacherName = pengaturan?.wali_kelas?.trim() || currentUser?.name || 'User';

  const navItems = [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Data Siswa', href: '/students', icon: Users },
    { label: 'Manajemen Siswa', href: '/student-management', icon: UserCog },
    { label: 'Presensi', href: '/attendance', icon: CalendarCheck },
    { label: 'Input Nilai TP', href: '/grades', icon: Award },
    { label: 'Rapor LPS / BLP', href: '/lps', icon: GraduationCap },
    { label: 'Jurnal Mengajar', href: '/journal', icon: BookOpen },
    { label: 'Laporan BTQ', href: '/btq', icon: Sparkles },
    { label: 'Catatan Guru', href: '/notes', icon: FileText },
    { label: 'File & Dokumen', href: '/documents', icon: FolderGit2 },
    { label: 'Generator GADM', href: '/gadm', icon: BookOpen },
    { label: 'Kelola Akun', href: '/accounts', icon: ShieldCheck },
    { label: 'Pengaturan', href: '/settings', icon: Settings },
  ];

  const allowedNavItems = navItems.filter((item) => 
    isRouteAllowed(currentUser?.role || 'superuser', item.href)
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity" 
        onClick={onClose} 
        aria-hidden="true" 
      />

      {/* Drawer Panel */}
      <div className="relative w-72 max-w-[80vw] h-full bg-white dark:bg-zinc-950 border-r border-slate-100 dark:border-zinc-800 shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-200">
        {/* Drawer Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <img
              src="/simni-logo.png"
              alt="SIMNI PRO"
              className="w-9 h-9 rounded-xl object-contain shadow-md bg-white dark:bg-zinc-900 p-1 border border-slate-100 dark:border-zinc-800"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-black text-slate-900 dark:text-zinc-100 tracking-tight">SIMNI</h2>
                <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 font-extrabold px-1.5 py-0.5 rounded">PRO</span>
              </div>
              <p className="text-[10px] font-semibold text-slate-400">Digital Classroom Hub</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Info Badge */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-zinc-900 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-xs shrink-0">
            {displayTeacherName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-800 dark:text-zinc-200 truncate">{displayTeacherName}</p>
            <p className="text-[10px] font-semibold text-slate-500 capitalize">
              {currentUser?.role === 'superuser' 
                ? 'Superuser (IT)' 
                : currentUser?.role === 'kepala_sekolah'
                ? 'Kepala Sekolah'
                : currentUser?.role === 'operator'
                ? 'Operator Tata Usaha'
                : currentUser?.role === 'guru_kelas' 
                ? `Wali Kelas ${currentUser.assignedClass}` 
                : `Guru Mapel ${currentUser?.subject || ''}${currentUser?.assignedGradeLevel ? ` (${currentUser.assignedGradeLevel})` : ''}`}
            </p>
          </div>
        </div>

        {/* Links Navigation */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={cn(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all duration-150',
                  isActive 
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20' 
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-zinc-200'
                )}
              >
                <Icon className={cn('w-4 h-4', isActive ? 'text-white' : 'text-slate-400 dark:text-zinc-500')} />
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Logout Action */}
        <div className="p-3 border-t border-slate-100 dark:border-zinc-800">
          <button
            onClick={() => {
              onClose();
              void secureLogout();
            }}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 border border-rose-200/80 dark:border-rose-800/60 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar Akun (Logout)
          </button>
        </div>

        {/* Drawer Footer: Build Identity */}
        <div className="p-4 border-t border-slate-100 dark:border-zinc-800 text-center bg-slate-50/50 dark:bg-zinc-900/50">
          <p className="text-[11px] font-bold text-slate-800 dark:text-zinc-200">SIMNI PRO build v2.4.0</p>
          <p className="text-[10px] text-slate-400 dark:text-zinc-500 font-medium">Dibuat oleh Kalumant</p>
        </div>
      </div>
    </div>
  );
};
