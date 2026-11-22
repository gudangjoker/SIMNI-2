'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { Shell } from '@/components/layout/Shell';
import { useAppStore } from '@/stores/app-store';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import {
  ShieldCheck,
  Inbox,
  CheckCircle2,
  XCircle,
  Eye,
  Clock,
  ArrowRightLeft,
  GraduationCap,
  UserMinus,
  Download,
  RefreshCw,
  Search,
  Award,
  Database
} from 'lucide-react';
import { ClassId } from '@/types/auth';
import { StudentPromotionProposal } from '@/types/student';
import { escapeCsvCell } from '@/lib/utils/sanitize';

const ALL_CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'];

export default function StudentManagementFeatureView() {
  const { toast } = useToast();

  const currentUser = useAppStore((state) => state.currentUser);
  const academicYear = useAppStore((state) => state.academicYear);
  const studentsMap = useAppStore((state) => state.students);
  const proposals = useAppStore((state) => state.proposals);
  const alumni = useAppStore((state) => state.alumni);
  const mutations = useAppStore((state) => state.mutations);
  const approvePromotionProposal = useAppStore((state) => state.approvePromotionProposal);
  const rejectPromotionProposal = useAppStore((state) => state.rejectPromotionProposal);
  const directTransferStudent = useAppStore((state) => state.directTransferStudent);
  const graduateBatchStudents = useAppStore((state) => state.graduateBatchStudents);
  const restoreAlumniStudent = useAppStore((state) => state.restoreAlumniStudent);
  const restoreMutatedStudent = useAppStore((state) => state.restoreMutatedStudent);

  const [activeTab, setActiveTab] = useState<'inbox' | 'direct' | 'graduation' | 'mutations'>('inbox');

  // Kelulusan Siswa State
  const [gradClass, setGradClass] = useState<ClassId>('6A');
  const [gradNotes, setGradNotes] = useState('');
  const [isConfirmGradOpen, setIsConfirmGradOpen] = useState(false);
  const [searchAlumni, setSearchAlumni] = useState('');
  const [searchMutation, setSearchMutation] = useState('');

  // Preview Modal State
  const [selectedProposal, setSelectedProposal] = useState<StudentPromotionProposal | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Reject Modal State
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  // Direct Transfer State (Mutasi Bebas Superuser)
  const [directSourceClass, setDirectSourceClass] = useState<ClassId>('1A');
  const [directStudentNisn, setDirectStudentNisn] = useState<string>('');
  const [directTargetClass, setDirectTargetClass] = useState<ClassId>('1B');
  const [directNotes, setDirectNotes] = useState<string>('');

  // Siswa untuk kelas asal yang dipilih pada Mutasi Langsung
  const sourceStudents = useMemo(() => {
    return Object.values(studentsMap)
      .filter((s) => s.Kelas === directSourceClass)
      .sort((a, b) => a['Nama Lengkap'].localeCompare(b['Nama Lengkap']));
  }, [studentsMap, directSourceClass]);

  // Siswa rombel kelas yang dipilih untuk kelulusan
  const gradClassStudents = useMemo(() => {
    return Object.values(studentsMap)
      .filter((s) => s.Kelas === gradClass)
      .sort((a, b) => a['Nama Lengkap'].localeCompare(b['Nama Lengkap']));
  }, [studentsMap, gradClass]);

  const handleExecuteGraduation = () => {
    if (gradClassStudents.length === 0) {
      toast(`Tidak ada siswa di Kelas ${gradClass} untuk diluluskan.`, 'warning');
      return;
    }

    graduateBatchStudents(
      gradClass,
      academicYear,
      currentUser?.name || 'Superuser',
      gradNotes.trim() || `Kelulusan Siswa Rombel ${gradClass} T.A. ${academicYear}`
    );

    toast(
      `Seluruh siswa Kelas ${gradClass} (${gradClassStudents.length} siswa) berhasil diluluskan dan diarsipkan ke Alumni! Rombel ${gradClass} telah kosong.`,
      'success'
    );
    setIsConfirmGradOpen(false);
    setGradNotes('');
  };

  const handleExportAlumniCsv = () => {
    if (alumni.length === 0) {
      toast('Belum ada data alumni untuk diekspor.', 'warning');
      return;
    }
    const headers = ['NISN', 'Nama Lengkap', 'Kelas Terakhir', 'Tahun Kelulusan', 'Tanggal Lulus', 'Diproses Oleh', 'Keterangan'];
    const rows = alumni.map((a) => [
      escapeCsvCell(a.nisn),
      escapeCsvCell(a.namaLengkap),
      escapeCsvCell(a.kelasTerakhir),
      escapeCsvCell(a.tahunLulus),
      escapeCsvCell(a.tanggalLulus),
      escapeCsvCell(a.diprosesOleh),
      escapeCsvCell(a.keterangan || '-')
    ]);
    const csvLines = [headers.map((h) => escapeCsvCell(h)).join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `Daftar_Alumni_SIMNI_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast('Data alumni berhasil diekspor ke CSV.', 'success');
  };

  const filteredAlumni = useMemo(() => {
    return alumni.filter((a) => 
      a.namaLengkap.toLowerCase().includes(searchAlumni.toLowerCase()) ||
      a.nisn.includes(searchAlumni) ||
      a.tahunLulus.toLowerCase().includes(searchAlumni.toLowerCase())
    );
  }, [alumni, searchAlumni]);

  const filteredMutations = useMemo(() => {
    return mutations.filter((m) =>
      m.namaLengkap.toLowerCase().includes(searchMutation.toLowerCase()) ||
      m.nisn.includes(searchMutation) ||
      m.alasan.toLowerCase().includes(searchMutation.toLowerCase())
    );
  }, [mutations, searchMutation]);

  const handleOpenPreview = (prop: StudentPromotionProposal) => {
    setSelectedProposal(prop);
    setIsPreviewOpen(true);
  };

  const handleApprove = (prop: StudentPromotionProposal) => {
    approvePromotionProposal(prop.id, currentUser?.name || 'Superuser');
    toast(
      prop.proposalType === 'graduation'
        ? `Kelulusan siswa Kelas ${prop.fromClass} disetujui! Siswa telah diarsipkan ke Alumni.`
        : `Formasi pengajuan rombel Kelas ${prop.fromClass} berhasil disetujui! Data siswa telah disesuaikan.`,
      'success'
    );
    if (isPreviewOpen) setIsPreviewOpen(false);
  };

  const handleOpenReject = (prop: StudentPromotionProposal) => {
    setSelectedProposal(prop);
    setRejectReason('');
    setIsRejectOpen(true);
  };

  const handleConfirmReject = () => {
    if (!selectedProposal) return;
    rejectPromotionProposal(selectedProposal.id, currentUser?.name || 'Superuser', rejectReason.trim() || 'Perlu penyesuaian formasi.');
    toast(`Pengajuan rombel Kelas ${selectedProposal.fromClass} telah ditolak / dikembalikan untuk revisi.`, 'warning');
    setIsRejectOpen(false);
    if (isPreviewOpen) setIsPreviewOpen(false);
  };

  // Eksekusi Mutasi Langsung
  const handleExecuteDirectTransfer = () => {
    if (!directStudentNisn) {
      toast('Silakan pilih siswa yang akan dimutasi terlebih dahulu.', 'warning');
      return;
    }
    if (directSourceClass === directTargetClass) {
      toast('Kelas tujuan harus berbeda dari kelas asal.', 'warning');
      return;
    }

    const st = studentsMap[directStudentNisn];
    directTransferStudent(directStudentNisn, directTargetClass, academicYear);
    toast(
      `Siswa ${st ? st['Nama Lengkap'] : directStudentNisn} berhasil dimutasi dari Kelas ${directSourceClass} ke Kelas ${directTargetClass}!`,
      'success'
    );
    setDirectStudentNisn('');
    setDirectNotes('');
  };

  const pendingCount = proposals.filter((p) => p.status === 'pending').length;

  return (
    <Shell>
      <div className="space-y-6">
        {/* Header Console */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight flex items-center gap-2.5">
              Konsol Manajemen Siswa & Mutasi Rombel (Superuser)
              <span className="text-[10px] bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-extrabold px-2.5 py-0.5 rounded-full">
                Otoritas Penuh
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Persetujuan formasi kenaikan rombel, kelulusan kelas 6 (alumni), dan buku mutasi siswa.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/settings"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-all shadow-sm"
              title="Akses Backup & Master Database Sekolah"
            >
              <Database className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Backup Master DB</span>
            </Link>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-700 max-w-full overflow-x-auto touch-pan-x">
          <button
            onClick={() => setActiveTab('inbox')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeTab === 'inbox'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
            }`}
          >
            <Inbox className="w-4 h-4" />
              Kotak Masuk Formasi
              {pendingCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-500 text-white">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('direct')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'direct'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
              }`}
            >
              <ArrowRightLeft className="w-4 h-4" />
              Mutasi Antar Kelas
            </button>
            <button
              onClick={() => setActiveTab('graduation')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'graduation'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-4 h-4" />
              Kelulusan & Alumni
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400">
                {alumni.length}
              </span>
            </button>
            <button
              onClick={() => setActiveTab('mutations')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'mutations'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
              }`}
            >
              <UserMinus className="w-4 h-4" />
              Buku Mutasi
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-400">
                {mutations.length}
              </span>
            </button>
          </div>

        {/* Tab 1: Kotak Masuk Pengajuan Formasi Guru */}
        {activeTab === 'inbox' && (
          <div className="space-y-4">
            {/* Banner Otoritas Approval */}
            <div className="p-4 bg-gradient-to-r from-amber-50/70 via-indigo-50/40 to-white dark:from-zinc-900 dark:to-zinc-950 border border-amber-200/80 dark:border-zinc-800 rounded-2xl flex items-center justify-between gap-4 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500 text-white rounded-xl shadow-sm shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    Verifikasi Usulan Kenaikan & Pemilahan Rombel Siswa
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Setiap usulan pemilahan rombel dari guru kelas masuk ke panel ini. Anda dapat meninjau rincian (*preview*) penempatan siswa ke paralel A atau B, lalu menyetujui atau menolak usulan tersebut.
                  </p>
                </div>
              </div>
            </div>

            {proposals.length === 0 ? (
              <div className="p-12 text-center bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-sm">
                <Clock className="w-10 h-10 text-slate-300 dark:text-zinc-600 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-slate-700 dark:text-zinc-300">Belum Ada Pengajuan Masuk</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Guru kelas dapat mengirimkan usulan formasi rombel kenaikan kelas dari menu Kelola Siswa.
                </p>
              </div>
            ) : (
              proposals.map((prop) => (
                <div
                  key={prop.id}
                  className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                          Usulan Kenaikan Rombel: Kelas {prop.fromClass} $\rightarrow$ T.A. {prop.targetAcademicYear}
                        </h3>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            prop.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : prop.status === 'rejected'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 animate-pulse'
                          }`}
                        >
                          {prop.status === 'approved'
                            ? 'Telah Disetujui'
                            : prop.status === 'rejected'
                            ? 'Ditolak'
                            : 'Menunggu Persetujuan'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Diajukan oleh: <strong className="text-slate-700 dark:text-zinc-300">{prop.submittedBy}</strong> pada {new Date(prop.submittedAt).toLocaleDateString('id-ID', { dateStyle: 'full' })}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenPreview(prop)}
                        className="text-xs font-bold"
                      >
                        <Eye className="w-3.5 h-3.5 mr-1.5" /> Preview Rincian ({prop.students.length} Siswa)
                      </Button>

                      {prop.status === 'pending' && (
                        <>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleApprove(prop)}
                            className="text-xs font-bold bg-emerald-600 hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Setujui
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenReject(prop)}
                            className="text-xs font-bold text-rose-600 hover:bg-rose-50 border-rose-200"
                          >
                            <XCircle className="w-3.5 h-3.5 mr-1" /> Tolak
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  {prop.notes && (
                    <div className="p-3 bg-slate-50 dark:bg-zinc-800/60 rounded-xl text-xs text-slate-600 dark:text-zinc-300">
                      <strong>Catatan Pengusul:</strong> {prop.notes}
                    </div>
                  )}

                  {/* Ringkasan Singkat Siswa */}
                  <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
                    <span className="font-bold text-slate-700 dark:text-zinc-300">Ringkasan Target:</span>
                    {Array.from(new Set(prop.students.map((s) => s.targetClass))).map((tc) => {
                      const count = prop.students.filter((s) => s.targetClass === tc).length;
                      return (
                        <span key={tc} className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-extrabold text-[11px]">
                          Kelas {tc}: {count} siswa
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 2: Mutasi Siswa Langsung (Otoritas Penuh Superuser Kapan Saja) */}
        {activeTab === 'direct' && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="p-6 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm space-y-5">
              <div className="border-b border-slate-100 dark:border-zinc-800 pb-3">
                <h2 className="text-sm font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
                  Formulir Mutasi Siswa Langsung (Pertengahan / Awal Tahun Ajaran)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pindahkan siswa antar rombel secara instan tanpa perlu menunggu pengajuan guru kelas.
                </p>
              </div>

              {/* 1. Pilih Kelas Asal */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  1. Pilih Kelas Asal Siswa:
                </label>
                <select
                  value={directSourceClass}
                  onChange={(e) => {
                    setDirectSourceClass(e.target.value as ClassId);
                    setDirectStudentNisn('');
                  }}
                  className="w-full px-3.5 py-2 text-xs font-bold bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                >
                  {ALL_CLASSES.map((c) => (
                    <option key={c} value={c}>Kelas {c}</option>
                  ))}
                </select>
              </div>

              {/* 2. Pilih Siswa yang Akan Dipindah */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  2. Pilih Nama Siswa ({sourceStudents.length} siswa di Kelas {directSourceClass}):
                </label>
                <select
                  value={directStudentNisn}
                  onChange={(e) => setDirectStudentNisn(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs font-bold bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                >
                  <option value="">-- Pilih Siswa yang Akan Dimutasi --</option>
                  {sourceStudents.map((s) => (
                    <option key={s.NISN} value={s.NISN}>
                      {s['Nama Lengkap']} (NISN: {s.NISN})
                    </option>
                  ))}
                </select>
              </div>

              {/* 3. Pilih Kelas Tujuan */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  3. Pindahkan ke Kelas Tujuan:
                </label>
                <select
                  value={directTargetClass}
                  onChange={(e) => setDirectTargetClass(e.target.value as ClassId)}
                  className="w-full px-3.5 py-2 text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl"
                >
                  {ALL_CLASSES.filter((c) => c !== directSourceClass).map((c) => (
                    <option key={c} value={c}>
                      Pindah ke Kelas {c}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4. Keterangan / Alasan Mutasi */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  4. Keterangan / Alasan Mutasi (Opsional):
                </label>
                <input
                  type="text"
                  value={directNotes}
                  onChange={(e) => setDirectNotes(e.target.value)}
                  placeholder="Misal: Permohonan wali murid / Penyesuaian paralel rombel"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>

              <div className="pt-2">
                <Button
                  variant="primary"
                  className="w-full font-bold shadow-lg shadow-indigo-600/20"
                  size="md"
                  onClick={handleExecuteDirectTransfer}
                  disabled={!directStudentNisn}
                >
                  <ArrowRightLeft className="w-4 h-4 mr-2" /> Eksekusi Mutasi Siswa Langsung
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Kelulusan Siswa & Buku Induk Alumni (Batch Kelas 6) */}
        {activeTab === 'graduation' && (
          <div className="space-y-6">
            {/* Kartu Eksekusi Kelulusan Massal */}
            <div className="p-5 bg-gradient-to-r from-indigo-50/80 via-blue-50/40 to-white dark:from-zinc-900 dark:to-zinc-950 border border-indigo-200/80 dark:border-zinc-800 rounded-2xl shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-indigo-600 text-white rounded-2xl shadow-sm shrink-0">
                    <GraduationCap className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                      Eksekusi Kelulusan Rombel (1-Klik Batch Graduation)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Meluluskan seluruh siswa dalam rombel (terutama Kelas 6A / 6B di akhir tahun pelajaran) dan memindahkannya ke Buku Induk Alumni.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs font-bold text-slate-600 dark:text-zinc-300">Pilih Rombel:</span>
                  <select
                    value={gradClass}
                    onChange={(e) => setGradClass(e.target.value as ClassId)}
                    className="text-xs font-black bg-white dark:bg-zinc-800 text-indigo-700 dark:text-indigo-400 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-zinc-700 shadow-sm"
                  >
                    {ALL_CLASSES.map((c) => (
                      <option key={c} value={c}>
                        Kelas {c} ({Object.values(studentsMap).filter((s) => s.Kelas === c).length} Siswa)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="p-4 bg-white dark:bg-zinc-900 border border-indigo-100 dark:border-zinc-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 dark:text-zinc-300">
                  Siswa aktif di <strong>Kelas {gradClass}</strong>: <strong className="text-indigo-600 dark:text-indigo-400 text-sm font-black">{gradClassStudents.length}</strong> siswa.
                  {gradClassStudents.length > 0 ? (
                    <span className="text-slate-400 block sm:inline sm:ml-2">
                      (Klik tombol untuk meluluskan seluruh rombel secara serentak)
                    </span>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 block sm:inline sm:ml-2 font-medium">
                      (Rombel ini sudah kosong atau belum memiliki siswa)
                    </span>
                  )}
                </div>

                <Button
                  variant="primary"
                  size="md"
                  onClick={() => setIsConfirmGradOpen(true)}
                  disabled={gradClassStudents.length === 0}
                  className="bg-indigo-600 hover:bg-indigo-700 font-bold shadow-md shadow-indigo-600/20"
                >
                  <GraduationCap className="w-4 h-4 mr-2" />
                  Luluskan Seluruh Siswa Kelas {gradClass}
                </Button>
              </div>
            </div>

            {/* Buku Induk Alumni SDIT */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm space-y-4 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <Award className="w-4 h-4 text-amber-500" />
                    Buku Induk Alumni (Arsip Siswa Lulus)
                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                      {alumni.length} Siswa Terdaftar
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Data siswa yang telah lulus tersimpan permanen di sini dan tidak lagi membebani rombel aktif.
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Cari nama, NISN, atau tahun..."
                      value={searchAlumni}
                      onChange={(e) => setSearchAlumni(e.target.value)}
                      className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                    />
                  </div>
                  <Button variant="outline" size="sm" onClick={handleExportAlumniCsv}>
                    <Download className="w-3.5 h-3.5 mr-1" /> Ekspor CSV
                  </Button>
                </div>
              </div>

              {filteredAlumni.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  Tidak ditemukan data alumni yang sesuai dengan pencarian.
                </div>
              ) : (
                <div className="overflow-x-auto touch-pan-x overscroll-contain">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-zinc-800/60 border-b border-slate-200/80 dark:border-zinc-800 text-slate-500 uppercase font-semibold sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-3 w-12 text-center">No</th>
                        <th className="px-4 py-3 w-28">NISN</th>
                        <th className="px-4 py-3">Nama Lengkap Siswa</th>
                        <th className="px-4 py-3 text-center">Kelas Terakhir</th>
                        <th className="px-4 py-3 text-center">Tahun Lulus</th>
                        <th className="px-4 py-3">Tanggal & Verifikator</th>
                        <th className="px-4 py-3 text-right w-28">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {filteredAlumni.map((a, idx) => (
                        <tr key={a.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/30">
                          <td className="px-4 py-3 text-center text-slate-400">{idx + 1}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{a.nisn}</td>
                          <td className="px-4 py-3 font-bold text-slate-900 dark:text-zinc-100">
                            {a.namaLengkap}
                            {a.keterangan && (
                              <p className="text-[10px] text-slate-400 font-normal">{a.keterangan}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="px-2 py-0.5 rounded font-bold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                              Kelas {a.kelasTerakhir}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center font-bold text-indigo-600 dark:text-indigo-400">
                            {a.tahunLulus}
                          </td>
                          <td className="px-4 py-3 text-slate-500 text-[11px]">
                            {a.tanggalLulus} &bull; {a.diprosesOleh}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (window.confirm(`Kembalikan data siswa ${a.namaLengkap} ke status aktif di Kelas ${a.kelasTerakhir}?`)) {
                                  restoreAlumniStudent(a.id);
                                  toast(`Siswa ${a.namaLengkap} berhasil dikembalikan ke rombel aktif Kelas ${a.kelasTerakhir}.`, 'success');
                                }
                              }}
                              title="Kembalikan ke status aktif"
                              className="text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 text-[11px]"
                            >
                              <RefreshCw className="w-3.5 h-3.5 mr-1" /> Restore
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: Buku Induk Siswa Mutasi Keluar */}
        {activeTab === 'mutations' && (
          <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm space-y-4 p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                  <UserMinus className="w-4 h-4 text-rose-500" />
                  Buku Induk Siswa Mutasi Keluar (Pindah Sekolah)
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300">
                    {mutations.length} Siswa Tercatat
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Rekapitulasi siswa yang pindah sekolah, pindah domisili, atau mengundurkan diri.
                </p>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari siswa mutasi..."
                  value={searchMutation}
                  onChange={(e) => setSearchMutation(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                />
              </div>
            </div>

            {filteredMutations.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                Belum ada data siswa mutasi keluar yang tercatat.
              </div>
            ) : (
              <div className="overflow-x-auto touch-pan-x overscroll-contain">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-zinc-800/90 backdrop-blur-xs border-b border-slate-200/80 dark:border-zinc-800 text-slate-500 uppercase font-semibold">
                    <tr>
                      <th className="px-4 py-3 w-12 text-center">No</th>
                      <th className="px-4 py-3 w-28">NISN</th>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3 text-center">Kelas Asal</th>
                      <th className="px-4 py-3">Alasan Mutasi & Sekolah Tujuan</th>
                      <th className="px-4 py-3">Tanggal & Pencatat</th>
                      <th className="px-4 py-3 text-right w-24">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredMutations.map((m, idx) => (
                      <tr key={m.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/30">
                        <td className="px-4 py-3 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{m.nisn}</td>
                        <td className="px-4 py-3 font-bold text-slate-900 dark:text-zinc-100">
                          {m.namaLengkap}
                          <span className={`ml-2 px-2 py-0.2 rounded text-[10px] font-bold ${
                            m.tipe === 'hapus_permanen' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                          }`}>
                            {m.tipe === 'hapus_permanen' ? 'Hapus Permanen' : 'Mutasi Keluar'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="px-2 py-0.5 rounded font-bold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                            Kelas {m.kelasAsal}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-800 dark:text-zinc-200">{m.alasan}</p>
                          {m.sekolahTujuan && (
                            <p className="text-[11px] text-slate-500 mt-0.5">Tujuan: <strong>{m.sekolahTujuan}</strong></p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500 text-[11px]">
                          {m.tanggalMutasi} &bull; {m.dicatatOleh}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (window.confirm(`Batalkan mutasi dan kembalikan siswa ${m.namaLengkap} ke Kelas ${m.kelasAsal}?`)) {
                                restoreMutatedStudent(m.id);
                                toast(`Siswa ${m.namaLengkap} berhasil dikembalikan ke Kelas ${m.kelasAsal}.`, 'success');
                              }
                            }}
                            title="Batalkan mutasi dan kembalikan siswa"
                            className="text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 text-[11px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Restore
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Modal Konfirmasi Kelulusan Siswa Rombel */}
        <Modal
          isOpen={isConfirmGradOpen}
          onClose={() => setIsConfirmGradOpen(false)}
          title={`Konfirmasi Kelulusan Siswa Kelas ${gradClass}`}
          description={`Anda akan meluluskan ${gradClassStudents.length} siswa rombel Kelas ${gradClass} secara serentak.`}
        >
          <div className="space-y-4">
            <div className="p-3.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-2xl flex items-start gap-3">
              <GraduationCap className="w-6 h-6 text-indigo-600 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-bold text-indigo-950 dark:text-indigo-200">
                  Perhatian Tindakan Kelulusan Massal
                </p>
                <p className="text-indigo-800/80 dark:text-indigo-300 mt-1">
                  Seluruh ({gradClassStudents.length}) siswa pada Kelas {gradClass} akan berstatus <strong>Lulus (Alumni SDIT)</strong> pada Tahun Ajaran <strong>{academicYear}</strong>. Rombel Kelas {gradClass} akan bersih dan kosong sehingga siap menerima siswa baru hasil kenaikan dari Kelas 5.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                Keterangan Kelulusan (Opsional):
              </label>
              <input
                type="text"
                value={gradNotes}
                onChange={(e) => setGradNotes(e.target.value)}
                placeholder={`Contoh: Kelulusan Angkatan SDIT Bina Muda T.A. ${academicYear}`}
                className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" size="md" onClick={() => setIsConfirmGradOpen(false)}>
                Batal
              </Button>
              <Button
                variant="primary"
                className="flex-1 font-bold bg-indigo-600 hover:bg-indigo-700"
                size="md"
                onClick={handleExecuteGraduation}
              >
                <GraduationCap className="w-4 h-4 mr-1.5" /> Eksekusi Kelulusan
              </Button>
            </div>
          </div>
        </Modal>

        {/* Modal Preview Rincian Siswa Pengajuan */}
        <Modal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          title={selectedProposal?.proposalType === 'graduation'
            ? `Rincian Usulan Kelulusan Siswa: Rombel Kelas ${selectedProposal?.fromClass} (Alumni SDIT)`
            : `Rincian Usulan Formasi: Kelas ${selectedProposal?.fromClass} -> T.A. ${selectedProposal?.targetAcademicYear}`
          }
          description={selectedProposal?.proposalType === 'graduation'
            ? `Diajukan oleh ${selectedProposal?.submittedBy}. Persetujuan ini akan mengarsipkan seluruh siswa ke Buku Alumni dan mengosongkan rombel ${selectedProposal?.fromClass}.`
            : `Diajukan oleh ${selectedProposal?.submittedBy}. Tinjau pembagian rombel paralel di bawah ini.`
          }
        >
          {selectedProposal && (
            <div className="space-y-4">
              <div className="max-h-80 overflow-y-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-800 sticky top-0 text-slate-500 uppercase font-semibold">
                    <tr>
                      <th className="px-3 py-2 w-8 text-center">No</th>
                      <th className="px-3 py-2">Nama Siswa</th>
                      <th className="px-3 py-2">{selectedProposal.proposalType === 'graduation' ? 'Status Kelulusan' : 'Target Kelas'}</th>
                      <th className="px-3 py-2">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {selectedProposal.students.map((st, idx) => (
                      <tr key={st.nisn}>
                        <td className="px-3 py-2 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-2 font-bold text-slate-800 dark:text-zinc-200">
                          {st.namaLengkap}
                          <p className="text-[10px] font-mono text-slate-400">{st.nisn}</p>
                        </td>
                        <td className="px-3 py-2 font-black text-indigo-600 dark:text-indigo-400">
                          {selectedProposal.proposalType === 'graduation' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                              <GraduationCap className="w-3.5 h-3.5" /> Lulus SD (Alumni)
                            </span>
                          ) : (
                            `Kelas ${st.targetClass}`
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{st.keterangan || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedProposal.status === 'pending' && (
                <div className="flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    className="flex-1 text-rose-600 border-rose-200"
                    size="md"
                    onClick={() => handleOpenReject(selectedProposal)}
                  >
                    <XCircle className="w-4 h-4 mr-1.5" /> Tolak Usulan
                  </Button>
                  <Button
                    variant="primary"
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 font-bold"
                    size="md"
                    onClick={() => handleApprove(selectedProposal)}
                  >
                    <CheckCircle2 className="w-4 h-4 mr-1.5" />
                    {selectedProposal.proposalType === 'graduation'
                      ? 'Setujui Kelulusan & Arsipkan ke Alumni'
                      : 'Setujui & Terapkan Formasi'
                    }
                  </Button>
                </div>
              )}
            </div>
          )}
        </Modal>

        {/* Modal Tolak Usulan dengan Alasan */}
        <Modal
          isOpen={isRejectOpen}
          onClose={() => setIsRejectOpen(false)}
          title="Tolak Pengajuan Formasi Rombel"
          description="Berikan catatan alasan penolakan agar guru kelas dapat melakukan revisi."
        >
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                Alasan Penolakan / Catatan Revisi:
              </label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                placeholder="Misal: Perlu menyeimbangkan jumlah siswa paralel A dan B..."
                className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" size="md" onClick={() => setIsRejectOpen(false)}>
                Batal
              </Button>
              <Button variant="danger" className="flex-1 font-bold" size="md" onClick={handleConfirmReject}>
                Konfirmasi Tolak
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </Shell>
  );
}
