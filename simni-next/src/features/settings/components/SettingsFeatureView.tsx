'use client';

import React, { useState } from 'react';
import { Shell } from '@/components/layout/Shell';
import { useAppStore } from '@/stores/app-store';
import { dbSet } from '@/lib/firebase/repository';
import { SchoolSettings } from '@/types/settings';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { 
  Settings, School, User, Database, HardDrive, Download, Save, 
  Info, Upload, FileSpreadsheet, FileText, Printer, CheckCircle2, 
  AlertTriangle, ShieldAlert, Sparkles, RefreshCw, ShieldCheck, Crown, LogOut
} from 'lucide-react';
import { secureLogout } from '@/lib/auth/secure-logout';
import { APP_BUILD_INFO } from '@/lib/constants/version';
import {
  generateMasterExcelWorkbook,
  generateUniversalCsv,
  generatePrintableHtmlReport,
  ReportExportData
} from '@/lib/export/annual-report-exporter';
import { sanitizeFilename } from '@/lib/utils/sanitize';
import {
  exportClassBackupJson,
  parseAndValidateClassBackup,
  restoreClassBackupToSystem,
  exportMasterDatabaseJson,
  parseAndValidateMasterBackup,
  restoreMasterDatabaseToSystem,
  ClassBackupPayload,
  MasterBackupPayload
} from '@/lib/backup/database-backup';

export default function SettingsFeatureView() {
  const { toast } = useToast();
  const activeKelas = useAppStore((state) => state.activeKelas);
  const academicYear = useAppStore((state) => state.academicYear);
  const settings = useAppStore((state) => state.pengaturan);
  const setCollection = useAppStore((state) => state.setCollection);
  const currentUser = useAppStore((state) => state.currentUser);

  const studentsMap = useAppStore((state) => state.students);
  const presensiMap = useAppStore((state) => state.presensi);
  const mapelTPMap = useAppStore((state) => state.mapelTP);
  const nilaiTPMap = useAppStore((state) => state.nilaiTP);
  const jurnalMap = useAppStore((state) => state.jurnal);
  const catatanMap = useAppStore((state) => state.catatan);

  const [activeTab, setActiveTab] = useState<'sekolah' | 'guru' | 'database'>('sekolah');

  // Form Identitas State
  const [namaSekolah, setNamaSekolah] = useState(settings.nama_sekolah);
  const [namaYayasan, setNamaYayasan] = useState(settings.nama_yayasan);
  const [tahunPelajaran, setTahunPelajaran] = useState(settings.tahun_pelajaran);
  const [kepalaSekolah, setKepalaSekolah] = useState(settings.kepala_sekolah || '');
  const [nuks, setNuks] = useState(settings.nuks_kepala_sekolah || '');
  const [waliKelas, setWaliKelas] = useState(settings.wali_kelas || currentUser?.name || '');
  const [nuptk, setNuptk] = useState(settings.nuptk_wali_kelas || '');
  const [isSaving, setIsSaving] = useState(false);

  React.useEffect(() => {
    setNamaSekolah(settings.nama_sekolah || '');
    setNamaYayasan(settings.nama_yayasan || '');
    setTahunPelajaran(settings.tahun_pelajaran || '');
    setKepalaSekolah(settings.kepala_sekolah || '');
    setNuks(settings.nuks_kepala_sekolah || '');
    setWaliKelas(settings.wali_kelas || currentUser?.name || '');
    setNuptk(settings.nuptk_wali_kelas || '');
  }, [
    activeKelas,
    settings.nama_sekolah,
    settings.nama_yayasan,
    settings.tahun_pelajaran,
    settings.kepala_sekolah,
    settings.nuks_kepala_sekolah,
    settings.wali_kelas,
    settings.nuptk_wali_kelas,
    currentUser?.name
  ]);

  // Local Class Restore State
  const [isClassRestoreModalOpen, setIsClassRestoreModalOpen] = useState(false);
  const [classRestoreFile, setClassRestoreFile] = useState<File | null>(null);
  const [parsedClassBackup, setParsedClassBackup] = useState<ClassBackupPayload | null>(null);
  const [classRestoreError, setClassRestoreError] = useState<string | null>(null);
  const [classRestoreMode, setClassRestoreMode] = useState<'overwrite' | 'merge'>('overwrite');
  const [isProcessingClassRestore, setIsProcessingClassRestore] = useState(false);

  // Master Restore State (Superuser)
  const [isMasterRestoreModalOpen, setIsMasterRestoreModalOpen] = useState(false);
  const [masterRestoreFile, setMasterRestoreFile] = useState<File | null>(null);
  const [parsedMasterBackup, setParsedMasterBackup] = useState<MasterBackupPayload | null>(null);
  const [masterRestoreError, setMasterRestoreError] = useState<string | null>(null);
  const [masterSecurityInput, setMasterSecurityInput] = useState('');
  const [isProcessingMasterRestore, setIsProcessingMasterRestore] = useState(false);

  // Export State
  const [isGeneratingExcel, setIsGeneratingExcel] = useState(false);
  const [csvExportType, setCsvExportType] = useState<'students' | 'attendance' | 'grades' | 'journals'>('students');

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);

    const updated: SchoolSettings = {
      ...settings,
      nama_sekolah: namaSekolah,
      nama_yayasan: namaYayasan,
      tahun_pelajaran: tahunPelajaran,
      kepala_sekolah: kepalaSekolah,
      nuks_kepala_sekolah: nuks,
      wali_kelas: waliKelas,
      nuptk_wali_kelas: nuptk
    };

    const res = await dbSet<SchoolSettings>('Pengaturan/Identitas', updated, activeKelas, academicYear);
    setIsSaving(false);

    if (res.success) {
      setCollection('pengaturan', updated);
      if (waliKelas.trim()) {
        const trimmedName = waliKelas.trim();
        const state = useAppStore.getState();
        if (state.currentUser) {
          state.setCurrentUser({ ...state.currentUser, name: trimmedName });
        }
        if (state.accounts?.length) {
          const updatedAccounts = state.accounts.map((acc) =>
            acc.uid === state.currentUser.uid ||
            (Boolean(state.currentUser.email) &&
              Boolean(acc.email) &&
              acc.email.toLowerCase() === state.currentUser.email.toLowerCase())
              ? { ...acc, name: trimmedName }
              : acc
          );
          state.setAccounts(updatedAccounts);
        }
      }
      if (res.pending) {
        toast('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
      } else {
        toast('Identitas dan pengaturan berhasil diperbarui.', 'success');
      }
    } else {
      toast(res.error || 'Gagal menyimpan pengaturan.', 'error');
    }
  };

  // ----------------------------------------------------
  // Helper Ekspor Data Umum
  // ----------------------------------------------------
  const getExportData = (): ReportExportData => {
    const classStudents = Object.values(studentsMap).filter((s) => s.Kelas === activeKelas);
    const classPresensi = Object.values(presensiMap).filter((p) => p.Kelas === activeKelas);
    const classGrades = Object.values(nilaiTPMap).filter((g) => g.Kelas === activeKelas);
    const classJournals = Object.values(jurnalMap).filter((j) => j.Kelas === activeKelas);
    const classNotes = Object.values(catatanMap).filter((n) => n.Kelas === activeKelas);

    return {
      settings,
      classId: activeKelas,
      academicYear,
      teacherName: currentUser.name || settings.wali_kelas || 'Guru Pengampu',
      students: classStudents,
      presensi: classPresensi,
      grades: classGrades,
      learningObjectives: Object.values(mapelTPMap),
      journals: classJournals,
      notes: classNotes
    };
  };

  const handleDownloadExcel = async () => {
    try {
      setIsGeneratingExcel(true);
      const data = getExportData();
      const blob = await generateMasterExcelWorkbook(data);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFilename(`Buku_Administrasi_Kelas_${activeKelas}_${academicYear}`)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Berkas Excel All-in-One berhasil diunduh.', 'success');
    } catch (err) {
      console.error(err);
      toast('Gagal menghasilkan berkas Excel.', 'error');
    } finally {
      setIsGeneratingExcel(false);
    }
  };

  const handleDownloadCsv = () => {
    const data = getExportData();
    const csvContent = generateUniversalCsv(csvExportType, data);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFilename(`SIMNI_${csvExportType}_Kelas_${activeKelas}_${academicYear}`)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast(`Berkas CSV (${csvExportType}) berhasil diunduh.`, 'success');
  };

  const handleOpenPrintHtml = () => {
    const data = getExportData();
    const htmlContent = generatePrintableHtmlReport(data);
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    toast('Laporan cetak / PDF terbuka di tab baru. Silakan tekan Cetak.', 'info');
  };

  // ----------------------------------------------------
  // Helper Backup & Restore Lokal Kelas
  // ----------------------------------------------------
  const handleDownloadClassBackup = () => {
    const fullState = useAppStore.getState();
    exportClassBackupJson(activeKelas, academicYear, currentUser, fullState);
    toast(`Berkas cadangan JSON Kelas ${activeKelas} berhasil diunduh.`, 'success');
  };

  const handleSelectClassBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setClassRestoreFile(file);
    setClassRestoreError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      const res = parseAndValidateClassBackup(text, activeKelas);
      if (res.valid && res.payload) {
        setParsedClassBackup(res.payload);
      } else {
        setClassRestoreError(res.error || 'Format berkas cadangan tidak valid.');
        setParsedClassBackup(null);
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteClassRestore = () => {
    if (!parsedClassBackup) return;
    setIsProcessingClassRestore(true);
    try {
      restoreClassBackupToSystem(parsedClassBackup, classRestoreMode);
      toast(`Data cadangan Kelas ${parsedClassBackup.classId} berhasil dipulihkan ke sistem!`, 'success');
      setIsClassRestoreModalOpen(false);
      setParsedClassBackup(null);
      setClassRestoreFile(null);
    } catch (err) {
      toast('Terjadi kesalahan saat memulihkan data.', 'error');
    } finally {
      setIsProcessingClassRestore(false);
    }
  };

  // ----------------------------------------------------
  // Helper Master Backup & Restore (Superuser)
  // ----------------------------------------------------
  const handleDownloadMasterBackup = () => {
    const fullState = useAppStore.getState();
    exportMasterDatabaseJson(currentUser, fullState);
    toast('Master Database cadangan seluruh sekolah berhasil diunduh.', 'success');
  };

  const handleSelectMasterBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMasterRestoreFile(file);
    setMasterRestoreError(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      const res = parseAndValidateMasterBackup(text);
      if (res.valid && res.payload) {
        setParsedMasterBackup(res.payload);
      } else {
        setMasterRestoreError(res.error || 'Format Master Database tidak sah.');
        setParsedMasterBackup(null);
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteMasterRestore = () => {
    if (!parsedMasterBackup) return;
    if (masterSecurityInput.trim() !== 'PULIHKAN MASTER') {
      toast('Ketik kata konfirmasi "PULIHKAN MASTER" dengan tepat untuk membuka kunci pemulihan.', 'warning');
      return;
    }

    setIsProcessingMasterRestore(true);
    try {
      restoreMasterDatabaseToSystem(parsedMasterBackup);
      toast('Master Database seluruh sekolah berhasil dipulihkan secara menyeluruh!', 'success');
      setIsMasterRestoreModalOpen(false);
      setParsedMasterBackup(null);
      setMasterRestoreFile(null);
      setMasterSecurityInput('');
    } catch (err) {
      toast('Terjadi kesalahan saat memulihkan Master Database.', 'error');
    } finally {
      setIsProcessingMasterRestore(false);
    }
  };

  return (
    <Shell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight flex items-center gap-2">
              Pusat Pengaturan Sistem & Basis Data
              <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 font-extrabold px-2.5 py-0.5 rounded-full">
                Kelas {activeKelas}
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Konfigurasi identitas sekolah, profil pendidik, ekspor multi-format, serta pencadangan &amp; pemulihan basis data.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto max-w-full">
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-700 overflow-x-auto touch-pan-x max-w-full">
              <button
                onClick={() => setActiveTab('sekolah')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'sekolah'
                    ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
                }`}
              >
                Identitas Sekolah
              </button>
              <button
                onClick={() => setActiveTab('guru')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  activeTab === 'guru'
                    ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
                }`}
              >
                Profil Guru
              </button>
              <button
                onClick={() => setActiveTab('database')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                  activeTab === 'database'
                    ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Database &amp; Ekspor
              </button>
            </div>

            <button
              type="button"
              onClick={() => void secureLogout()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200/80 dark:border-rose-800/60 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar Akun
            </button>
          </div>
        </div>

        {activeTab === 'sekolah' && (
          <div className="p-6 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm max-w-2xl">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 mb-4 flex items-center gap-2">
              <School className="w-4 h-4 text-indigo-600" /> Identitas Satuan Pendidikan
            </h2>

            <form onSubmit={handleSaveIdentity} className="space-y-4">
              <Input
                label="Nama Sekolah"
                value={namaSekolah}
                onChange={(e) => setNamaSekolah(e.target.value)}
                required
              />
              <Input
                label="Nama Yayasan"
                value={namaYayasan}
                onChange={(e) => setNamaYayasan(e.target.value)}
                required
              />
              <Input
                label="Tahun Pelajaran Aktif"
                value={tahunPelajaran}
                onChange={(e) => setTahunPelajaran(e.target.value)}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Nama Kepala Sekolah"
                  value={kepalaSekolah}
                  onChange={(e) => setKepalaSekolah(e.target.value)}
                />
                <Input
                  label="NUKS Kepala Sekolah"
                  value={nuks}
                  onChange={(e) => setNuks(e.target.value)}
                />
              </div>

              <div className="pt-2">
                <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
                  <Save className="w-4 h-4 mr-1.5" /> Simpan Identitas Sekolah
                </Button>
              </div>
            </form>
          </div>
        )}

        {activeTab === 'guru' && (
          <div className="p-6 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm max-w-2xl">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 mb-4 flex items-center gap-2">
              <User className="w-4 h-4 text-indigo-600" /> Profil Wali Kelas & Pendidik
            </h2>

            <form onSubmit={handleSaveIdentity} className="space-y-4">
              <Input
                label="Nama Lengkap Wali Kelas & Gelar"
                placeholder="Cth: Siti Aminah, S.Pd."
                value={waliKelas}
                onChange={(e) => setWaliKelas(e.target.value)}
              />
              <Input
                label="NUPTK / NIP Pendidik"
                placeholder="16 digit NUPTK"
                value={nuptk}
                onChange={(e) => setNuptk(e.target.value)}
              />

              <div className="pt-2">
                <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
                  <Save className="w-4 h-4 mr-1.5" /> Perbarui Profil Pendidik
                </Button>
              </div>
            </form>
          </div>
        )}

        {activeTab === 'database' && (
          <div className="space-y-6 max-w-4xl">
            {/* ======================================================== */}
            {/* SECTION 1: Cadangan & Pemulihan Lokal Kelas (Semua Role) */}
            {/* ======================================================== */}
            <div className="p-6 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-emerald-500 text-white rounded-xl shadow-sm shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                      Cadangan &amp; Pemulihan Lokal Kelas {activeKelas}
                      <span className="text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold px-2 py-0.2 rounded-full">
                        Semua Pendidik
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Pencadangan dan pemulihan data kelas Anda (Siswa, Presensi, Nilai, Jurnal, Catatan) dalam berkas snapshot JSON offline.
                    </p>
                  </div>
                </div>

                <div className="text-xs text-slate-400">
                  T.A. <strong>{academicYear}</strong>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="outline" size="sm" onClick={handleDownloadClassBackup} className="font-bold">
                  <Download className="w-4 h-4 mr-1.5 text-emerald-600" />
                  Unduh Cadangan JSON Kelas
                </Button>
                <Button 
                  variant="primary" 
                  size="sm" 
                  onClick={() => {
                    setClassRestoreFile(null);
                    setParsedClassBackup(null);
                    setClassRestoreError(null);
                    setIsClassRestoreModalOpen(true);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 font-bold"
                >
                  <Upload className="w-4 h-4 mr-1.5" />
                  Pulihkan (Restore) Cadangan Kelas
                </Button>
              </div>
            </div>

            {/* ======================================================== */}
            {/* SECTION 2: Ekspor Format Umum (Laptop & Mobile Phone)   */}
            {/* ======================================================== */}
            <div className="p-6 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm space-y-4">
              <div className="flex items-center gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    Ekspor Administrasi Tahun Ajaran (Format Umum Laptop &amp; Mobile)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Berkas dapat dibuka langsung di laptop maupun ponsel dengan MS Excel, Google Sheets, WPS Office, atau dicetak ke PDF.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                {/* Format 1: Multi-Sheet Excel */}
                <div className="p-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/80 rounded-2xl flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-xs">
                      <FileSpreadsheet className="w-4 h-4" />
                      Paket Lengkap Excel (.xlsx)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                      Buku multi-sheet terformat rapi: Data Siswa, Rekap Presensi, Nilai TP, Jurnal, dan Catatan. Siap buka di PC &amp; WPS Office HP.
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleDownloadExcel}
                    isLoading={isGeneratingExcel}
                    className="w-full font-bold shadow-md shadow-indigo-600/20"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" /> Unduh Buku Excel (.xlsx)
                  </Button>
                </div>

                {/* Format 2: Universal CSV */}
                <div className="p-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/80 rounded-2xl flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                      <FileText className="w-4 h-4" />
                      Universal Tabular (.csv)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                      Format tabel teks universal yang sangat ringan. Kompatibel di semua gadget tanpa perlu lisensi Office.
                    </p>
                    <select
                      value={csvExportType}
                      onChange={(e) => setCsvExportType(e.target.value as 'students' | 'attendance' | 'grades' | 'journals')}
                      className="w-full mt-2 text-[11px] font-semibold p-1.5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-lg"
                    >
                      <option value="students">Data Siswa Rombel</option>
                      <option value="attendance">Rekapitulasi Presensi</option>
                      <option value="grades">Daftar Nilai TP</option>
                      <option value="journals">Jurnal Harian Mengajar</option>
                    </select>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadCsv}
                    className="w-full font-bold text-emerald-700 dark:text-emerald-300 border-emerald-300"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" /> Unduh Berkas CSV
                  </Button>
                </div>

                {/* Format 3: Laporan Web Cetak / PDF */}
                <div className="p-4 bg-slate-50 dark:bg-zinc-800/60 border border-slate-200/80 dark:border-zinc-700/80 rounded-2xl flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-xs">
                      <Printer className="w-4 h-4" />
                      Dokumen Cetak / PDF (.html)
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                      Dokumen resmi ber-kop SDIT Bina Muda dengan tanda tangan dan tombol 1-klik cetak/simpan PDF otomatis di laptop atau ponsel.
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleOpenPrintHtml}
                    className="w-full font-bold text-rose-700 dark:text-rose-300 border-rose-300"
                  >
                    <Printer className="w-3.5 h-3.5 mr-1" /> Buka &amp; Simpan ke PDF
                  </Button>
                </div>
              </div>
            </div>

            {/* ======================================================== */}
            {/* SECTION 3: Master Database Superuser (Superuser Only)   */}
            {/* ======================================================== */}
            {currentUser.role === 'superuser' && (
              <div className="p-6 bg-gradient-to-r from-amber-50/80 via-orange-50/30 to-white dark:from-zinc-900 dark:to-zinc-950 border-2 border-amber-300/80 dark:border-amber-800 rounded-3xl shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-200/80 dark:border-zinc-800 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-sm shrink-0">
                      <Crown className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-amber-950 dark:text-amber-200 flex items-center gap-2">
                        Master Database Cadangan &amp; Pemulihan
                        <span className="text-[10px] bg-amber-200 text-amber-900 font-extrabold px-2 py-0.2 rounded-full">
                          Khusus Superuser
                        </span>
                      </h2>
                      <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                        Pencadangan dan pemulihan database tunggal untuk <strong>seluruh sekolah</strong> (Semua Kelas 1A-6B, Akun Guru, Buku Alumni, Buku Mutasi, Pengaturan).
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-3 bg-amber-100/60 dark:bg-amber-950/40 rounded-xl text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Fitur ini memegang otoritas master sistem. Mengunduh master database menghasilkan 1 berkas tunggal yang dapat dipindahkan ke server baru, perangkat lain, atau disimpan sebagai arsip tahunan sekolah.
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleDownloadMasterBackup}
                    className="font-bold border-amber-400 text-amber-900 dark:text-amber-200 hover:bg-amber-100/50"
                  >
                    <Download className="w-4 h-4 mr-1.5 text-amber-600" />
                    Unduh Master Database JSON (Seluruh Sekolah)
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      setMasterRestoreFile(null);
                      setParsedMasterBackup(null);
                      setMasterRestoreError(null);
                      setMasterSecurityInput('');
                      setIsMasterRestoreModalOpen(true);
                    }}
                    className="font-bold bg-amber-600 hover:bg-amber-700"
                  >
                    <Upload className="w-4 h-4 mr-1.5" />
                    Pulihkan (Restore) Master Database Penuh
                  </Button>
                </div>
              </div>
            )}

            {/* Cache offline & Info versi */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
                <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100 mb-1 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-indigo-500" /> Pembersihan Cache Offline
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 mb-3">
                  Segarkan penyimpanan sementara Service Worker dan IndexedDB jika aplikasi terasa lambat.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    if (typeof window !== 'undefined') window.location.reload();
                  }}
                  className="text-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1" /> Muat Ulang &amp; Segarkan
                </Button>
              </div>

              <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
                <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100 mb-1 flex items-center gap-2">
                  <Info className="w-4 h-4 text-indigo-500" /> Versi &amp; Legalitas
                </h3>
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src="/simni-logo.png"
                    alt="SIMNI PRO"
                    className="w-10 h-10 rounded-xl object-contain bg-slate-50 dark:bg-zinc-800 p-1 border border-slate-200 dark:border-zinc-700"
                  />
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-zinc-100">{APP_BUILD_INFO.buildString}</p>
                    <p className="text-[10px] text-slate-500 dark:text-zinc-400">{APP_BUILD_INFO.creator}</p>
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                      ✓ Rilis Resmi Terverifikasi SDIT Bina Muda
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* MODAL 1: Pulihkan Cadangan Lokal Kelas                  */}
        {/* ======================================================== */}
        <Modal
          isOpen={isClassRestoreModalOpen}
          onClose={() => setIsClassRestoreModalOpen(false)}
          title={`Pulihkan (Restore) Cadangan Data Kelas ${activeKelas}`}
          description="Pilih berkas cadangan JSON yang pernah Anda unduh sebelumnya."
        >
          <div className="space-y-4">
            <div className="p-4 border-2 border-dashed border-slate-300 dark:border-zinc-700 rounded-2xl text-center hover:border-emerald-500 transition-colors cursor-pointer bg-slate-50/50 dark:bg-zinc-800/40">
              <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                Pilih Berkas Cadangan Kelas (.json)
              </p>
              <input
                type="file"
                accept=".json"
                onChange={handleSelectClassBackupFile}
                className="mt-2 text-xs text-slate-500 file:mr-2 file:py-1 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
              />
            </div>

            {classRestoreError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{classRestoreError}</span>
              </div>
            )}

            {parsedClassBackup && (
              <div className="space-y-3">
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl space-y-2">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Berkas Terverifikasi Sah: Kelas {parsedClassBackup.classId}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-zinc-300 pt-1">
                    <div>Tahun Ajaran: <strong>{parsedClassBackup.academicYear}</strong></div>
                    <div>Pencadang: <strong>{parsedClassBackup.exportedBy}</strong></div>
                    <div>Waktu Cadangan: <strong>{new Date(parsedClassBackup.exportedAt).toLocaleDateString('id-ID')}</strong></div>
                    <div>Jumlah Siswa: <strong>{parsedClassBackup.summary.totalSiswa} Siswa</strong></div>
                    <div>Catatan Presensi: <strong>{parsedClassBackup.summary.totalPresensi} Baris</strong></div>
                    <div>Nilai TP Tercatat: <strong>{parsedClassBackup.summary.totalNilai} Nilai</strong></div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Mode Pemulihan Data:
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      onClick={() => setClassRestoreMode('overwrite')}
                      className={`p-2.5 rounded-xl border text-xs cursor-pointer ${
                        classRestoreMode === 'overwrite'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 font-bold'
                          : 'border-slate-200 dark:border-zinc-700'
                      }`}
                    >
                      <input type="radio" checked={classRestoreMode === 'overwrite'} onChange={() => {}} className="mr-1.5" />
                      Timpa Bersih (Overwrite)
                    </div>
                    <div
                      onClick={() => setClassRestoreMode('merge')}
                      className={`p-2.5 rounded-xl border text-xs cursor-pointer ${
                        classRestoreMode === 'merge'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 font-bold'
                          : 'border-slate-200 dark:border-zinc-700'
                      }`}
                    >
                      <input type="radio" checked={classRestoreMode === 'merge'} onChange={() => {}} className="mr-1.5" />
                      Gabungkan (Merge)
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <Button variant="ghost" size="sm" onClick={() => setIsClassRestoreModalOpen(false)}>
                Batal
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleExecuteClassRestore}
                disabled={!parsedClassBackup || isProcessingClassRestore}
                isLoading={isProcessingClassRestore}
                className="bg-emerald-600 hover:bg-emerald-700 font-bold"
              >
                Konfirmasi Pemulihan Data
              </Button>
            </div>
          </div>
        </Modal>

        {/* ======================================================== */}
        {/* MODAL 2: Pulihkan Master Database Superuser              */}
        {/* ======================================================== */}
        <Modal
          isOpen={isMasterRestoreModalOpen}
          onClose={() => setIsMasterRestoreModalOpen(false)}
          title="Pemulihan Master Database Seluruh Sekolah (Superuser)"
          description="Tindakan berisiko tinggi. Memulihkan basis data seluruh sekolah dari berkas master."
        >
          <div className="space-y-4">
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs text-rose-900 dark:text-rose-200">
                <p className="font-bold">PERINGATAN SISTEM KRITIS</p>
                <p className="mt-0.5 leading-relaxed">
                  Pemulihan Master Database akan menimpa seluruh akun guru, penempatan kelas, buku alumni, buku mutasi, dan basis data semua rombel kelas 1A-6B dengan data di dalam berkas cadangan ini.
                </p>
              </div>
            </div>

            <div className="p-4 border-2 border-dashed border-slate-300 dark:border-zinc-700 rounded-2xl text-center hover:border-amber-500 transition-colors cursor-pointer bg-slate-50/50 dark:bg-zinc-800/40">
              <Upload className="w-8 h-8 text-amber-500 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                Pilih Berkas Master Database (.json)
              </p>
              <input
                type="file"
                accept=".json"
                onChange={handleSelectMasterBackupFile}
                className="mt-2 text-xs text-slate-500 file:mr-2 file:py-1 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-amber-50 file:text-amber-800 hover:file:bg-amber-100"
              />
            </div>

            {masterRestoreError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{masterRestoreError}</span>
              </div>
            )}

            {parsedMasterBackup && (
              <div className="space-y-3">
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-2xl space-y-2">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4 text-amber-600" />
                    Master Database Sah: {parsedMasterBackup.institution}
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 dark:text-zinc-300 pt-1">
                    <div>Pencadang: <strong>{parsedMasterBackup.exportedBy}</strong></div>
                    <div>Waktu: <strong>{new Date(parsedMasterBackup.exportedAt).toLocaleDateString('id-ID')}</strong></div>
                    <div>Total Akun Guru: <strong>{parsedMasterBackup.summary.totalAccounts} Akun</strong></div>
                    <div>Buku Alumni: <strong>{parsedMasterBackup.summary.totalAlumni} Siswa Lulus</strong></div>
                    <div>Buku Mutasi: <strong>{parsedMasterBackup.summary.totalMutations} Siswa</strong></div>
                    <div>Snapshot Workspaces: <strong>{parsedMasterBackup.summary.totalWorkspacesRecorded} Rombel</strong></div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-rose-700 dark:text-rose-400 mb-1">
                    Konfirmasi Keamanan: Ketik <span className="underline font-mono">PULIHKAN MASTER</span> untuk melanjutkan
                  </label>
                  <Input
                    value={masterSecurityInput}
                    onChange={(e) => setMasterSecurityInput(e.target.value)}
                    placeholder="Ketik persis: PULIHKAN MASTER"
                    className="text-xs font-mono font-bold"
                  />
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <Button variant="ghost" size="sm" onClick={() => setIsMasterRestoreModalOpen(false)}>
                Batal
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleExecuteMasterRestore}
                disabled={!parsedMasterBackup || masterSecurityInput.trim() !== 'PULIHKAN MASTER' || isProcessingMasterRestore}
                isLoading={isProcessingMasterRestore}
                className="font-bold bg-rose-600 hover:bg-rose-700"
              >
                Konfirmasi Pulihkan Master Database
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </Shell>
  );
}
