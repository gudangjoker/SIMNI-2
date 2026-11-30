'use client';

import React, { useState } from 'react';
import { Shell } from '@/components/layout/Shell';
import { useAppStore } from '@/stores/app-store';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import {
  ShieldCheck,
  KeyRound,
  QrCode,
  Copy,
  ToggleLeft,
  ToggleRight,
  Palette,
  Calendar,
  RotateCcw,
  Check
} from 'lucide-react';
import QRCode from 'qrcode';
import { CABANG_SENI_OPTIONS } from '@/lib/constants/subjects';
import { ClassId, SpecialistSubject, SpecialistGradeLevel, UserSession } from '@/types/auth';
import { SPECIALIST_SUBJECTS } from '@/lib/auth/access-policy';

const CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'];

export default function AccountsFeatureView() {
  const { toast } = useToast();
  const academicYear = useAppStore((state) => state.academicYear);
  const setAcademicYear = useAppStore((state) => state.setAcademicYear);
  const currentUser = useAppStore((state) => state.currentUser);
  const accounts = useAppStore((state) => state.accounts);
  const setAccounts = useAppStore((state) => state.setAccounts);
  const updateUserAssignment = useAppStore((state) => state.updateUserAssignment);
  const resetAccountsToDefault = useAppStore((state) => state.resetAccountsToDefault);

  // Switch Buka / Tutup Pendaftaran Guru
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedReg = localStorage.getItem('simni_registration_open');
      if (savedReg !== null) return savedReg === 'true';
    }
    return true;
  });

  // Konfigurasi Cabang Seni Dinamis Tahun Ajaran
  const [cabangSeni, setCabangSeni] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedSeni = localStorage.getItem('simni_cabang_seni');
      if (savedSeni && CABANG_SENI_OPTIONS.includes(savedSeni)) return savedSeni;
    }
    return 'Seni Rupa';
  });

  // Input Tahun Ajaran Baru State
  const [newYearInput, setNewYearInput] = useState(academicYear);
  const [isYearModalOpen, setIsYearModalOpen] = useState(false);

  const toggleRegistrationSwitch = () => {
    const next = !isRegistrationOpen;
    setIsRegistrationOpen(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('simni_registration_open', String(next));
      void fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set_registration_status', open: next })
      }).catch(() => {});
    }
    toast(
      next ? 'Portal pendaftaran guru sekarang DIBUKA.' : 'Portal pendaftaran guru sekarang DITUTUP secara manual.',
      next ? 'success' : 'warning'
    );
  };

  const handleChangeCabangSeni = (val: string) => {
    setCabangSeni(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('simni_cabang_seni', val);
    }
    toast(
      `Cabang seni tahun ajaran ini disetel menjadi: ${val}. Seluruh modul penilaian dan jurnal telah diselaraskan.`,
      'success'
    );
  };

  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteClass, setInviteClass] = useState('1B');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [inviteQrDataUrl, setInviteQrDataUrl] = useState<string | null>(null);

  const handleGenerateInvite = async () => {
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_invite', slot: inviteClass })
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.data?.code) {
        throw new Error(data.error || 'Gagal membuat kode undangan di server.');
      }
      const code = data.data.code;
      setGeneratedCode(code);
      const url = await QRCode.toDataURL(code, { width: 300, margin: 1, color: { dark: '#1e1b4b', light: '#ffffff' } });
      setInviteQrDataUrl(url);
      toast(`Token undangan dan QR Code resmi untuk ${inviteClass} berhasil dibuat.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat token undangan.';
      toast(msg, 'error');
    }
  };

  const handleCopyCode = () => {
    if (!generatedCode) return;
    navigator.clipboard.writeText(generatedCode);
    toast('Kode undangan berhasil disalin ke clipboard.', 'success');
  };

  const handleClassAssignmentChange = (uid: string, newClass: ClassId) => {
    const target = accounts.find((a) => a.uid === uid);
    updateUserAssignment(uid, newClass, target?.subject, target?.assignedGradeLevel);
    toast(`Penempatan ${target?.name || 'Guru'} berhasil diubah ke Kelas ${newClass}.`, 'success');
  };

  const handleSubjectAssignmentChange = (uid: string, newSubj: SpecialistSubject) => {
    const target = accounts.find((a) => a.uid === uid);
    updateUserAssignment(uid, target?.assignedClass || '1A', newSubj, target?.assignedGradeLevel);
    toast(`Mata pelajaran ${target?.name || 'Guru'} berhasil disetel ke ${newSubj}.`, 'success');
  };

  const handleGradeLevelAssignmentChange = (uid: string, newGradeLevel: SpecialistGradeLevel) => {
    const target = accounts.find((a) => a.uid === uid);
    const defaultClass: ClassId = newGradeLevel === '4-6' ? '4A' : '1A';
    updateUserAssignment(uid, defaultClass, target?.subject || 'PJOK', newGradeLevel);
    toast(`Jenjang tugas ${target?.name || 'Guru'} berhasil disetel ke Kelas ${newGradeLevel}.`, 'success');
  };

  const handleApplyNewAcademicYear = () => {
    const clean = newYearInput.trim();
    if (!clean) {
      toast('Tahun ajaran tidak boleh kosong.', 'warning');
      return;
    }
    setAcademicYear(clean);
    setIsYearModalOpen(false);
    toast(`Tahun Ajaran Aktif berhasil diubah menjadi ${clean}. Data tahun lama tersimpan sebagai arsip.`, 'success');
  };

  const handleResetDefaults = () => {
    if (!window.confirm('Kembalikan seluruh formasi penempatan guru ke konfigurasi default?')) return;
    resetAccountsToDefault();
    toast('Formasi penempatan akun guru berhasil di-reset ke default.', 'info');
  };

  const [approvingUid, setApprovingUid] = useState<string | null>(null);
  const [approvalGradeLevels, setApprovalGradeLevels] = useState<
    Record<string, SpecialistGradeLevel | ''>
  >({});

  const handleApproveRegistration = async (acc: UserSession) => {
    const regId = acc.registrationId || acc.uid;
    const gradeLevel = approvalGradeLevels[acc.uid] || '';
    if (acc.role === 'guru_mapel' && !gradeLevel) {
      toast('Pilih jenjang tugas terlebih dahulu sebelum menyetujui guru mapel.', 'warning');
      return;
    }

    setApprovingUid(acc.uid);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'approve_registration',
          regId,
          ...(acc.role === 'guru_mapel' && gradeLevel ? { assignedGradeLevel: gradeLevel } : {})
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Gagal menyetujui pendaftaran akun.');
      }
      setAccounts(
        accounts.map((a) =>
          a.uid === acc.uid
            ? {
                ...a,
                status: 'active',
                ...(acc.role === 'guru_mapel' && gradeLevel
                  ? { assignedGradeLevel: gradeLevel }
                  : {})
              }
            : a
        )
      );
      toast(`Pendaftaran ${acc.name} berhasil disetujui.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyetujui pendaftaran akun.';
      toast(msg, 'error');
    } finally {
      setApprovingUid(null);
    }
  };

  return (
    <Shell>
      <div className="space-y-6" suppressHydrationWarning>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight">
              Konsol Kelola Akun Pendidik & Penempatan Kelas ({currentUser?.role === 'operator' ? 'Operator TU' : 'Superuser'})
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Otoritas penempatan rombel guru, pembagian tugas tahun ajaran, dan audit akun sekolah.
            </p>
          </div>

          <div className="flex items-center flex-wrap gap-2.5">
            {/* Button Manajemen Tahun Ajaran */}
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => { setNewYearInput(academicYear); setIsYearModalOpen(true); }}
              className="border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/30 font-bold"
            >
              <Calendar className="w-4 h-4 mr-1.5" /> T.A. {academicYear}
            </Button>

            {/* Switch Manual Buka / Tutup Pendaftaran */}
            <div 
              onClick={toggleRegistrationSwitch}
              className={'flex items-center gap-2 px-3 py-1.5 rounded-xl border cursor-pointer select-none transition-all ' + (
                isRegistrationOpen
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500/40 text-rose-700 dark:text-rose-400'
              )}
              title="Klik untuk membuka/menutup portal pendaftaran guru"
            >
              {isRegistrationOpen ? <ToggleRight className="w-4 h-4 text-emerald-600" /> : <ToggleLeft className="w-4 h-4 text-rose-600" />}
              <span className="text-xs font-bold">
                Pendaftaran: {isRegistrationOpen ? 'DIBUKA' : 'DITUTUP'}
              </span>
            </div>

            <Button variant="primary" size="sm" onClick={() => setIsInviteOpen(true)}>
              <KeyRound className="w-4 h-4 mr-1.5" /> Buat Token QR
            </Button>

            {currentUser?.role === 'superuser' && (
              <button
                onClick={handleResetDefaults}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 rounded-xl hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                title="Reset Formasi Penempatan ke Default"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Banner Penjelasan Otoritas Superuser */}
        <div className="p-4 bg-gradient-to-r from-amber-50/70 via-indigo-50/40 to-white dark:from-zinc-900 dark:to-zinc-950 border border-amber-200/80 dark:border-zinc-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-sm shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                Otoritas Penempatan Kelas Tahun Ajaran Aktif ({academicYear})
                <span className="text-[10px] bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-extrabold px-2 py-0.5 rounded-full">
                  Tanpa Registrasi Ulang
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                Guru tidak otomatis naik kelas. Superuser berwenang menempatkan guru kelas ke rombel mana saja (termasuk kelas yang diampu Superuser) langsung melalui tabel di bawah. Perubahan seketika berlaku saat guru membuka aplikasi.
              </p>
            </div>
          </div>
        </div>

        {/* Widget Pengaturan Cabang Seni Tahun Ajaran */}
        <div className="p-4 bg-gradient-to-r from-indigo-50/70 via-purple-50/40 to-white dark:from-zinc-900 dark:to-zinc-950 border border-indigo-200/80 dark:border-zinc-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm shrink-0">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                  Cabang Seni Kurikulum Merdeka (T.A. {academicYear})
                </h3>
                <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 px-2 py-0.5 rounded-full font-bold">
                  Aktif: {cabangSeni}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Pilihan cabang seni resmi sekolah. Seluruh modul penilaian TP dan jurnal otomatis menggunakan nama cabang seni yang dipilih.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Pilih Cabang:</label>
            <select
              value={cabangSeni}
              onChange={(e) => handleChangeCabangSeni(e.target.value)}
              className="px-3 py-1.5 text-xs font-bold bg-white dark:bg-zinc-800 border border-indigo-300 dark:border-zinc-700 rounded-xl text-indigo-700 dark:text-indigo-300 focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-sm"
            >
              {CABANG_SENI_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
            <p className="text-xs text-slate-400 font-semibold">Total Pendidik Terdaftar</p>
            <p className="text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1">
              {accounts.length} Akun
            </p>
          </div>
          <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">Wali / Guru Kelas</p>
            <p className="text-2xl font-black text-slate-900 dark:text-zinc-100 mt-1">
              {accounts.filter((a) => a.role === 'guru_kelas' || a.role === 'superuser').length} Rombel
            </p>
          </div>
          <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
            <p className="text-xs text-indigo-500 font-semibold">Guru Spesialis / Bidang Studi</p>
            <p className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
              {accounts.filter((a) => a.role === 'guru_mapel').length} Mata Pelajaran
            </p>
          </div>
        </div>

        {/* Table List Akun dengan Penempatan Bebas */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                Daftar Pendidik & Penugasan Kelas (Tahun Ajaran {academicYear})
              </h2>
              <p className="text-[11px] text-slate-400">
                Gunakan dropdown di kolom &quot;Penempatan Kelas / Mapel&quot; untuk memindahkan kelas guru secara langsung.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto touch-pan-x overscroll-contain">
            <table className="w-full text-left text-xs min-w-[700px]">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-zinc-800/90 backdrop-blur-xs border-b border-slate-200/80 dark:border-zinc-800 text-slate-500 font-semibold uppercase">
                <tr>
                  <th className="px-4 py-3">Nama Pendidik</th>
                  <th className="px-4 py-3">Alamat Email</th>
                  <th className="px-4 py-3">Peran Sistem</th>
                  <th className="px-4 py-3">Penempatan Kelas / Mapel (Otoritas Superuser)</th>
                  <th className="px-4 py-3 text-center">Status Akun</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                {accounts.map((acc) => {
                  const isCurrent = acc.uid === currentUser?.uid;
                  return (
                    <tr 
                      key={acc.uid} 
                      className={`hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition-colors ${
                        isCurrent ? 'bg-indigo-50/30 dark:bg-indigo-950/20' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-zinc-100">
                        <div className="flex items-center gap-2">
                          <span>{acc.name}</span>
                          {isCurrent && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                              Akun Anda
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-500 font-mono text-[11px]">{acc.email}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          acc.role === 'superuser'
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                            : acc.role === 'kepala_sekolah'
                            ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300'
                            : acc.role === 'operator'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                            : acc.role === 'guru_kelas'
                            ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300'
                            : 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300'
                        }`}>
                          {acc.role === 'superuser'
                            ? 'Superuser'
                            : acc.role === 'kepala_sekolah'
                            ? 'Kepala Sekolah'
                            : acc.role === 'operator'
                            ? 'Operator TU'
                            : acc.role === 'guru_kelas'
                            ? 'Guru Kelas'
                            : 'Guru Mapel'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {acc.role === 'guru_mapel' ? (
                          <div className="flex items-center gap-2">
                            <select
                              value={acc.subject || 'PJOK'}
                              onChange={(e) => handleSubjectAssignmentChange(acc.uid, e.target.value as SpecialistSubject)}
                              className="px-2.5 py-1 text-xs font-extrabold bg-purple-50 dark:bg-purple-950/40 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800 rounded-lg cursor-pointer focus:ring-2 focus:ring-purple-500 shadow-sm"
                            >
                              {SPECIALIST_SUBJECTS.map((sp) => (
                                <option key={sp} value={sp}>Mapel {sp}</option>
                              ))}
                            </select>
                            <select
                              value={acc.assignedGradeLevel || 'all'}
                              onChange={(e) => handleGradeLevelAssignmentChange(acc.uid, e.target.value as SpecialistGradeLevel)}
                              className="px-2.5 py-1 text-xs font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 rounded-lg cursor-pointer focus:ring-2 focus:ring-indigo-500 shadow-sm"
                            >
                              <option value="1-3">Kelas 1 - 3 (1A-3B)</option>
                              <option value="4-6">Kelas 4 - 6 (4A-6B)</option>
                              <option value="all">Semua Kelas (1A-6B)</option>
                            </select>
                          </div>
                        ) : acc.role === 'kepala_sekolah' ? (
                          <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                            (Pimpinan • Supervisi Semua Rombel)
                          </span>
                        ) : acc.role === 'operator' ? (
                          <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                            (Tata Usaha • Pengelola Data Pokok)
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <select
                              value={acc.assignedClass}
                              onChange={(e) => handleClassAssignmentChange(acc.uid, e.target.value as ClassId)}
                              className={`px-3 py-1 text-xs font-black rounded-lg cursor-pointer border shadow-sm transition-all focus:ring-2 ${
                                acc.role === 'superuser'
                                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 focus:ring-amber-500'
                                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700 focus:ring-emerald-500'
                              }`}
                            >
                              {CLASSES.map((c) => (
                                <option key={c} value={c}>
                                  Kelas {c}
                                </option>
                              ))}
                            </select>
                            <span className="text-[10px] text-slate-400">
                              {acc.role === 'superuser' ? '(Pengampu Superuser)' : '(Wali Terkunci)'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {acc.status === 'pending_approval' ? (
                          <div className="flex flex-col items-center gap-1.5">
                            <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/60 dark:border-amber-800/60">
                              Menunggu Persetujuan
                            </span>
                            <div className="flex items-center gap-1.5">
                              {acc.role === 'guru_mapel' && (
                                <select
                                  value={approvalGradeLevels[acc.uid] || ''}
                                  onChange={(e) =>
                                    setApprovalGradeLevels((prev) => ({
                                      ...prev,
                                      [acc.uid]: e.target.value as SpecialistGradeLevel | ''
                                    }))
                                  }
                                  className="px-2 py-1 text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 rounded-lg cursor-pointer"
                                >
                                  <option value="">Pilih Jenjang</option>
                                  <option value="1-3">Kelas 1 - 3</option>
                                  <option value="4-6">Kelas 4 - 6</option>
                                  <option value="all">Semua Kelas</option>
                                </select>
                              )}
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={approvingUid === acc.uid}
                                onClick={() => void handleApproveRegistration(acc)}
                              >
                                <Check className="w-3.5 h-3.5" /> Setujui
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60">
                            Aktif
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal Manajemen Tahun Ajaran Baru */}
      <Modal
        isOpen={isYearModalOpen}
        onClose={() => setIsYearModalOpen(false)}
        title="Manajemen Tahun Ajaran Baru"
        description="Ganti atau buka tahun ajaran baru. Data tahun ajaran lama tetap tersimpan abadi sebagai arsip di database."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
              Pilih / Ketik Tahun Ajaran Baru:
            </label>
            <div className="flex gap-2">
              <select
                value={newYearInput}
                onChange={(e) => setNewYearInput(e.target.value)}
                className="flex-1 px-3.5 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl font-bold text-slate-800 dark:text-zinc-200"
              >
                {['2025-2026', '2026-2027', '2027-2028', '2028-2029'].map((yr) => (
                  <option key={yr} value={yr}>
                    Tahun Pelajaran {yr} {yr === academicYear ? '(Saat Ini)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3.5 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl text-[11px] text-blue-800 dark:text-blue-300 leading-relaxed">
            <p className="font-bold mb-1">Informasi Penting:</p>
            <ul className="list-disc list-inside space-y-0.5 text-[10px]">
              <li>Guru <strong>tidak perlu registrasi ulang</strong> akun saat tahun ajaran baru dimulai.</li>
              <li>Superuser dapat langsung menata penempatan kelas guru pada tabel di halaman ini.</li>
              <li>Data nilai, presensi, dan jurnal tahun ajaran {academicYear} akan aman tersimpan sebagai arsip.</li>
            </ul>
          </div>

          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" size="md" onClick={() => setIsYearModalOpen(false)}>
              Batal
            </Button>
            <Button variant="primary" className="flex-1" size="md" onClick={handleApplyNewAcademicYear}>
              Terapkan Tahun Ajaran
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Buat Undangan dengan QR Code */}
      <Modal 
        isOpen={isInviteOpen} 
        onClose={() => { setIsInviteOpen(false); setGeneratedCode(null); setInviteQrDataUrl(null); }} 
        title="Buat Token Undangan & QR Code"
        description="Pendidik dapat memindai QR code ini di halaman pendaftaran untuk aktivasi otomatis."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">Penugasan Rombel / Guru Spesialis</label>
            <select
              value={inviteClass}
              onChange={(e) => setInviteClass(e.target.value)}
              className="w-full px-3.5 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl font-bold"
            >
              <optgroup label="Guru Kelas (Wali Kelas)">
                {['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'].map((c) => (
                  <option key={c} value={c}>Kelas {c}</option>
                ))}
              </optgroup>
              <optgroup label="Guru Bidang Studi (Spesialis)">
                {['PJOK', 'PAI', 'Bahasa Inggris', 'Bahasa Arab', 'Komputer'].map((sp) => (
                  <option key={sp} value={sp}>Guru {sp}</option>
                ))}
              </optgroup>
            </select>
          </div>

          <Button variant="primary" className="w-full" size="md" onClick={handleGenerateInvite}>
            <QrCode className="w-4 h-4 mr-2" /> Generate Token & QR Code
          </Button>

          {generatedCode && inviteQrDataUrl && (
            <div className="p-5 bg-gradient-to-br from-indigo-50 to-white dark:from-zinc-900 dark:to-zinc-950 border border-indigo-200 dark:border-zinc-800 rounded-3xl text-center space-y-3 shadow-inner">
              <div className="p-3 bg-white rounded-2xl inline-block shadow-md border border-slate-100">
                <img src={inviteQrDataUrl} alt="QR Undangan" className="w-44 h-44 mx-auto" />
              </div>

              <div>
                <p className="text-[11px] text-slate-500 font-medium">Kode Undangan Mandiri:</p>
                <div className="flex items-center justify-center gap-2 mt-1">
                  <span className="text-lg font-black font-mono tracking-wider text-indigo-700 dark:text-indigo-400">
                    {generatedCode}
                  </span>
                  <button onClick={handleCopyCode} className="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-slate-100 cursor-pointer" title="Salin Kode">
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-slate-400">Berlaku satu kali registrasi untuk penugasan {inviteClass}.</p>
            </div>
          )}
        </div>
      </Modal>
    </Shell>
  );
}
