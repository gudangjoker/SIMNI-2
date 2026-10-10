'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Shell } from '@/components/layout/Shell';
import { useAppStore } from '@/stores/app-store';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import {
  Users,
  Send,
  CheckCircle,
  AlertCircle,
  Clock,
  ArrowRight,
  ArrowLeft,
  Layers,
  Sparkles,
  UserCheck,
  ChevronRight,
  ShieldCheck,
  Calendar,
  Plus,
  GraduationCap,
  UserMinus,
  Trash2,
  Award
} from 'lucide-react';
import { ClassId } from '@/types/auth';
import { Student, StudentPromotionItem, StudentPromotionProposal } from '@/types/student';
import { dbRemove } from '@/lib/firebase/repository';

const ALL_CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B', '5A', '5B', '6A', '6B'];

// Menghitung rekomendasi kelas berikutnya (misal 1B -> 2B / 2A)
function getDefaultTargetClass(currentClass: ClassId): { parallelSame: ClassId; parallelOther: ClassId } {
  const match = currentClass.match(/^([1-6])([AB])$/);
  if (!match) return { parallelSame: currentClass, parallelOther: currentClass };
  const level = parseInt(match[1], 10);
  const letter = match[2];
  const nextLevel = Math.min(6, level + 1);
  const otherLetter = letter === 'A' ? 'B' : 'A';
  return {
    parallelSame: `${nextLevel}${letter}` as ClassId,
    parallelOther: `${nextLevel}${otherLetter}` as ClassId
  };
}

export default function StudentClassManageFeatureView() {
  const { toast } = useToast();
  const router = useRouter();

  const activeKelas = useAppStore((state) => state.activeKelas);
  const academicYear = useAppStore((state) => state.academicYear);
  const currentUser = useAppStore((state) => state.currentUser);
  const studentsMap = useAppStore((state) => state.students);
  const proposals = useAppStore((state) => state.proposals);
  const submitPromotionProposal = useAppStore((state) => state.submitPromotionProposal);

  const [activeTab, setActiveTab] = useState<'form' | 'history'>('form');

  // Next academic year calculation (misal '2026-2027' -> '2027-2028')
  const defaultNextYear = useMemo(() => {
    const parts = academicYear.split('-');
    if (parts.length === 2) {
      const y1 = parseInt(parts[0], 10);
      const y2 = parseInt(parts[1], 10);
      if (!isNaN(y1) && !isNaN(y2)) return `${y1 + 1}-${y2 + 1}`;
    }
    return '2027-2028';
  }, [academicYear]);

  const [targetYear, setTargetYear] = useState(defaultNextYear);
  const [proposalNotes, setProposalNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Siswa rombel kelas saat ini
  const classStudents = useMemo(() => {
    return Object.values(studentsMap)
      .filter((s) => s.Kelas === activeKelas)
      .sort((a, b) => a['Nama Lengkap'].localeCompare(b['Nama Lengkap']));
  }, [studentsMap, activeKelas]);

  const isGradeSix = useMemo(() => activeKelas.startsWith('6'), [activeKelas]);
  const [isGraduationMode, setIsGraduationMode] = useState(activeKelas.startsWith('6'));

  const mutateOutStudent = useAppStore((state) => state.mutateOutStudent);
  const setCollection = useAppStore((state) => state.setCollection);

  // Mutation / Delete Modal State
  const [isMutationModalOpen, setIsMutationModalOpen] = useState(false);
  const [targetMutationStudent, setTargetMutationStudent] = useState<Student | null>(null);
  const [mutationType, setMutationType] = useState<'mutasi_keluar' | 'hapus_permanen'>('mutasi_keluar');
  const [mutationReason, setMutationReason] = useState('Pindah Sekolah / Ikut Orang Tua ke Luar Kota');
  const [mutationCustomReason, setMutationCustomReason] = useState('');
  const [mutationTargetSchool, setMutationTargetSchool] = useState('');
  const [isProcessingMutation, setIsProcessingMutation] = useState(false);

  const openMutationModal = (student: Student) => {
    setTargetMutationStudent(student);
    setMutationType('mutasi_keluar');
    setMutationReason('Pindah Sekolah / Ikut Orang Tua ke Luar Kota');
    setMutationCustomReason('');
    setMutationTargetSchool('');
    setIsMutationModalOpen(true);
  };

  const handleExecuteMutation = async () => {
    if (!targetMutationStudent) return;

    const finalReason = mutationReason === 'Lainnya' 
      ? (mutationCustomReason.trim() || 'Alasan lainnya') 
      : mutationReason;

    setIsProcessingMutation(true);

    try {
      mutateOutStudent(
        targetMutationStudent.NISN,
        finalReason,
        mutationTargetSchool.trim(),
        currentUser?.name || 'Wali Kelas',
        mutationType === 'hapus_permanen'
      );

      await dbRemove(`Siswa/${targetMutationStudent.NISN}`, targetMutationStudent.Kelas, academicYear);

      const next = { ...studentsMap };
      delete next[targetMutationStudent.NISN];
      setCollection('students', next);

      toast(
        mutationType === 'mutasi_keluar'
          ? `Siswa ${targetMutationStudent['Nama Lengkap']} berhasil dimutasi keluar dari rombel.`
          : `Data siswa ${targetMutationStudent['Nama Lengkap']} berhasil dihapus permanen dari sistem.`,
        'success'
      );

      setIsMutationModalOpen(false);
    } catch (err) {
      toast('Terjadi kesalahan saat memproses mutasi siswa.', 'error');
    } finally {
      setIsProcessingMutation(false);
    }
  };

  const { parallelSame, parallelOther } = useMemo(
    () => getDefaultTargetClass(activeKelas),
    [activeKelas]
  );

  // State target kelas per siswa (map: nisn -> targetClass)
  const [studentTargets, setStudentTargets] = useState<Record<string, ClassId>>({});
  const [studentNotes, setStudentNotes] = useState<Record<string, string>>({});

  // Helper mendapatkan target kelas untuk seorang siswa
  const getTargetClassFor = (nisn: string): ClassId => {
    return studentTargets[nisn] || parallelSame;
  };

  const handleSetTargetClass = (nisn: string, target: ClassId) => {
    setStudentTargets((prev) => ({ ...prev, [nisn]: target }));
  };

  const handleSetStudentNote = (nisn: string, note: string) => {
    setStudentNotes((prev) => ({ ...prev, [nisn]: note }));
  };

  // Batch actions
  const handleSetAllToSame = () => {
    const next: Record<string, ClassId> = {};
    classStudents.forEach((s) => {
      next[s.NISN] = parallelSame;
    });
    setStudentTargets(next);
    toast(`Semua siswa disetel naik ke Kelas ${parallelSame}.`, 'info');
  };

  const handleSetAllToOther = () => {
    const next: Record<string, ClassId> = {};
    classStudents.forEach((s) => {
      next[s.NISN] = parallelOther;
    });
    setStudentTargets(next);
    toast(`Semua siswa disetel pindah ke Kelas ${parallelOther}.`, 'info');
  };

  // Submit pengajuan formasi ke Superuser
  const handleSubmitProposal = () => {
    if (classStudents.length === 0) {
      toast('Belum ada siswa di kelas ini untuk diajukan formasi.', 'warning');
      return;
    }

    setIsSubmitting(true);

    const isGrad = isGradeSix && isGraduationMode;
    const items: StudentPromotionItem[] = classStudents.map((s) => ({
      nisn: s.NISN,
      namaLengkap: s['Nama Lengkap'],
      currentClass: s.Kelas,
      targetClass: isGrad ? activeKelas : getTargetClassFor(s.NISN),
      keterangan: isGrad
        ? 'Lulus Jenjang SD (Calon Alumni)'
        : (studentNotes[s.NISN] || (
            getTargetClassFor(s.NISN) === parallelSame 
              ? `Tetap paralel ${parallelSame.slice(-1)}` 
              : `Pindah ke paralel ${getTargetClassFor(s.NISN).slice(-1)}`
          ))
    }));

    const proposalId = `PROP_${Date.now()}_${activeKelas}`;
    const newProposal: StudentPromotionProposal = {
      id: proposalId,
      fromClass: activeKelas,
      proposalType: isGrad ? 'graduation' : 'promotion',
      submittedBy: currentUser?.name || 'Wali Kelas',
      submittedByUid: currentUser?.uid || 'USR_UNKNOWN',
      sourceAcademicYear: academicYear,
      targetAcademicYear: isGrad ? academicYear : targetYear,
      status: 'pending',
      submittedAt: new Date().toISOString(),
      notes: proposalNotes.trim() || (isGrad
        ? `Pengajuan kelulusan seluruh siswa rombel ${activeKelas} angkatan T.A. ${academicYear}.`
        : `Pengajuan formasi pembagian kelas dari rombel ${activeKelas} untuk T.A. ${targetYear}.`),
      students: items
    };

    submitPromotionProposal(newProposal);
    setIsSubmitting(false);
    toast(
      isGrad 
        ? 'Pengajuan kelulusan siswa rombel berhasil dikirim ke Superuser.' 
        : 'Formulir pengajuan formasi siswa berhasil dikirim ke Superuser untuk ditinjau.', 
      'success'
    );
    setActiveTab('history');
  };

  // Riwayat pengajuan milik rombel ini
  const myProposals = useMemo(() => {
    return proposals.filter((p) => p.fromClass === activeKelas);
  }, [proposals, activeKelas]);

  return (
    <Shell>
      <div className="space-y-6">
        {/* Header Navigation Breadcrumb */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
              <Link href="/students" className="hover:text-indigo-600 transition-colors flex items-center gap-1 font-semibold">
                <ArrowLeft className="w-3.5 h-3.5" /> Data Siswa
              </Link>
              <span>/</span>
              <span className="text-slate-700 dark:text-zinc-300 font-bold">Kelola Siswa & Kenaikan Rombel</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight flex items-center gap-2.5">
              Kelola Siswa & Kenaikan Rombel - Kelas {activeKelas}
              <span className="text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400 font-extrabold px-2.5 py-0.5 rounded-full">
                Wali Kelas
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Pilah siswa rombel {activeKelas} untuk penempatan kenaikan kelas (paralel A atau B) pada tahun ajaran baru.
            </p>
          </div>

          {/* Tab Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-zinc-800 rounded-xl border border-slate-200/80 dark:border-zinc-700 self-start sm:self-auto">
            <button
              onClick={() => setActiveTab('form')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'form'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
              }`}
            >
              Form Pengajuan Kenaikan
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
              }`}
            >
              Riwayat Pengajuan
              {myProposals.filter((p) => p.status === 'pending').length > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
              )}
            </button>
          </div>
        </div>

        {/* Tab 1: Form Pengajuan Kenaikan */}
        {activeTab === 'form' && (
          <div className="space-y-6">
            {/* Banner Panduan Pengajuan */}
            <div className="p-4 bg-gradient-to-r from-indigo-50/80 via-blue-50/40 to-white dark:from-zinc-900 dark:to-zinc-950 border border-indigo-200/80 dark:border-zinc-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-600 text-white rounded-xl shadow-sm shrink-0">
                  {isGradeSix ? <GraduationCap className="w-5 h-5" /> : <Sparkles className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    {isGradeSix 
                      ? `Kelulusan Siswa Rombel Tingkat Akhir (Kelas ${activeKelas})`
                      : `Pemilahan Paralel Kenaikan Kelas (${activeKelas} → Kelas ${parallelSame} / ${parallelOther})`
                    }
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    {isGradeSix
                      ? `Siswa Kelas ${activeKelas} merupakan jenjang akhir sekolah dasar. Pengajuan ini akan meluluskan siswa dan mengarsipkan mereka ke data Alumni, sehingga rombel ${activeKelas} siap menerima angkatan baru dari Kelas 5.`
                      : 'Siswa tidak selalu otomatis berada di paralel yang sama. Anda dapat memilah setiap siswa apakah naik ke kelas paralel A atau tetap di paralel B. Pengajuan ini akan diteruskan ke Superuser untuk dipratinjau (preview) dan disetujui.'
                    }
                  </p>
                </div>
              </div>

              {/* Konfigurasi Tahun Ajaran */}
              <div className="flex items-center gap-2 shrink-0 bg-white dark:bg-zinc-900 px-3 py-2 rounded-xl border border-indigo-100 dark:border-zinc-800">
                <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-300">
                  {isGradeSix ? 'T.A. Kelulusan:' : 'Target T.A.:'}
                </label>
                <select
                  value={targetYear}
                  onChange={(e) => setTargetYear(e.target.value)}
                  className="text-xs font-black bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 rounded-lg border-0 cursor-pointer focus:ring-2 focus:ring-indigo-500"
                >
                  {['2026-2027', '2027-2028', '2028-2029'].map((yr) => (
                    <option key={yr} value={yr}>
                      T.A. {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Action Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm">
              <div className="flex items-center gap-2 flex-wrap">
                {isGradeSix ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800">
                      <GraduationCap className="w-4 h-4 text-indigo-600" />
                      Status Rombel: Calon Kelulusan SD ({classStudents.length} Siswa)
                    </span>
                  </div>
                ) : (
                  <>
                    <span className="text-xs font-bold text-slate-600 dark:text-zinc-300">Set Massal Cepat:</span>
                    <Button variant="outline" size="sm" onClick={handleSetAllToSame} className="text-xs font-bold">
                      Set Semua ke {parallelSame}
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleSetAllToOther} className="text-xs font-bold">
                      Set Semua ke {parallelOther}
                    </Button>
                  </>
                )}
              </div>

              <div className="text-xs font-semibold text-slate-500">
                Total Siswa: <strong className="text-slate-900 dark:text-zinc-100">{classStudents.length}</strong> siswa terdaftar
              </div>
            </div>

            {/* Table Pemilahan Siswa */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between">
                <h2 className="text-xs font-bold text-slate-900 dark:text-zinc-100">
                  {isGradeSix
                    ? `Daftar Siswa Kelas ${activeKelas} (Siap Lulus Jenjang SD)`
                    : `Daftar Siswa Rombel ${activeKelas} & Pilihan Kenaikan Kelas`
                  }
                </h2>
                <span className="text-[11px] text-slate-400">
                  Gunakan tombol <strong>Mutasi</strong> jika ada siswa yang pindah sekolah
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-800/60 border-b border-slate-200/80 dark:border-zinc-800 text-slate-500 font-semibold uppercase">
                    <tr>
                      <th className="px-4 py-3 w-12 text-center">No</th>
                      <th className="px-4 py-3 w-28">NISN</th>
                      <th className="px-4 py-3">Nama Lengkap Siswa</th>
                      <th className="px-4 py-3 text-center w-24">Kelas Asal</th>
                      <th className="px-4 py-3 w-56">{isGradeSix ? 'Status Kelulusan' : 'Target Kenaikan Kelas'}</th>
                      <th className="px-4 py-3">Keterangan / Alasan</th>
                      <th className="px-4 py-3 text-right w-24">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {classStudents.map((st, idx) => {
                      const currentTarget = getTargetClassFor(st.NISN);
                      const isShifted = currentTarget !== parallelSame;
                      return (
                        <tr 
                          key={st.NISN}
                          className={`hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition-colors ${
                            isShifted ? 'bg-amber-50/30 dark:bg-amber-950/20' : ''
                          }`}
                        >
                          <td className="px-4 py-3 text-center font-bold text-slate-400">{idx + 1}</td>
                          <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{st.NISN}</td>
                          <td className="px-4 py-3 font-bold text-slate-900 dark:text-zinc-100">
                            {st['Nama Lengkap']}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300">
                              {st.Kelas}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {isGradeSix ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-lg text-xs font-bold">
                                <GraduationCap className="w-3.5 h-3.5 text-indigo-500" />
                                Lulus Jenjang SD
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <select
                                  value={currentTarget}
                                  onChange={(e) => handleSetTargetClass(st.NISN, e.target.value as ClassId)}
                                  className={`px-2.5 py-1 text-xs font-black rounded-lg border cursor-pointer focus:ring-2 shadow-sm ${
                                    isShifted
                                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-700 focus:ring-amber-500'
                                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700 focus:ring-emerald-500'
                                  }`}
                                >
                                  {ALL_CLASSES.map((c) => (
                                    <option key={c} value={c}>
                                      Naik ke Kelas {c}
                                    </option>
                                  ))}
                                </select>
                                {isShifted && (
                                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400">
                                    Pindah Paralel
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              value={studentNotes[st.NISN] || ''}
                              placeholder={isGradeSix ? 'Catatan kelulusan (opsional)' : 'Misal: Pindah ke paralel A / Rekomendasi psikotes'}
                              onChange={(e) => handleSetStudentNote(st.NISN, e.target.value)}
                              className="w-full px-2.5 py-1 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg text-slate-700 dark:text-zinc-300 placeholder:text-slate-400"
                            />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openMutationModal(st)}
                              title="Mutasi Keluar (Pindah Sekolah) / Hapus"
                              className="text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs"
                            >
                              <UserMinus className="w-3.5 h-3.5 mr-1" /> Mutasi
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Form Catatan Pengajuan & Submit */}
            <div className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Catatan untuk Superuser (Opsional):
                </label>
                <textarea
                  value={proposalNotes}
                  onChange={(e) => setProposalNotes(e.target.value)}
                  rows={2}
                  placeholder={isGradeSix 
                    ? 'Tuliskan keterangan pengajuan kelulusan angkatan kelas 6 ini...'
                    : 'Tuliskan keterangan pendukung pengajuan formasi kenaikan rombel ini...'
                  }
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-200 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <p className="text-[11px] text-slate-400">
                  Pengajuan akan masuk ke konsol <strong>Manajemen Siswa (Superuser)</strong> untuk diverifikasi.
                </p>
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleSubmitProposal}
                  disabled={isSubmitting || classStudents.length === 0}
                  className="font-bold shadow-lg shadow-indigo-600/20"
                >
                  {isGradeSix ? (
                    <>
                      <GraduationCap className="w-4 h-4 mr-2" />
                      {isSubmitting ? 'Mengirim Pengajuan...' : `Ajukan Kelulusan Rombel ${activeKelas}`}
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4 mr-2" />
                      {isSubmitting ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan Formasi ke Superuser'}
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Riwayat Pengajuan Rombel */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            {myProposals.length === 0 ? (
              <div className="p-12 text-center bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-sm">
                <Clock className="w-10 h-10 text-slate-300 dark:text-zinc-600 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-slate-700 dark:text-zinc-300">Belum Ada Pengajuan Formasi</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Buka tab &quot;Form Pengajuan Kenaikan&quot; untuk mengajukan formasi rombel siswa tahun ajaran depan.
                </p>
              </div>
            ) : (
              myProposals.map((prop) => (
                <div
                  key={prop.id}
                  className="p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-2xl shadow-sm space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900 dark:text-zinc-100">
                          Pengajuan Kenaikan Rombel Kelas {prop.fromClass} $\rightarrow$ T.A. {prop.targetAcademicYear}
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
                            ? 'Disetujui Superuser'
                            : prop.status === 'rejected'
                            ? 'Ditolak / Perlu Revisi'
                            : 'Menunggu Persetujuan'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Diajukan pada {new Date(prop.submittedAt).toLocaleDateString('id-ID', { dateStyle: 'full' })} oleh {prop.submittedBy}
                      </p>
                    </div>

                    <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      {prop.students.length} Siswa Diajukan
                    </div>
                  </div>

                  {prop.notes && (
                    <div className="p-3 bg-slate-50 dark:bg-zinc-800/60 rounded-xl text-xs text-slate-600 dark:text-zinc-300">
                      <strong>Catatan:</strong> {prop.notes}
                    </div>
                  )}

                  {/* Ringkasan Distribusi */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-zinc-800/40 text-slate-500 font-semibold uppercase">
                        <tr>
                          <th className="px-3 py-2">Nama Siswa</th>
                          <th className="px-3 py-2">NISN</th>
                          <th className="px-3 py-2">Kelas Asal</th>
                          <th className="px-3 py-2">Target Kenaikan</th>
                          <th className="px-3 py-2">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                        {prop.students.map((st) => (
                          <tr key={st.nisn}>
                            <td className="px-3 py-2 font-bold text-slate-800 dark:text-zinc-200">{st.namaLengkap}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-400">{st.nisn}</td>
                            <td className="px-3 py-2">Kelas {st.currentClass}</td>
                            <td className="px-3 py-2 font-black text-indigo-600 dark:text-indigo-400">
                              Kelas {st.targetClass}
                            </td>
                            <td className="px-3 py-2 text-slate-500">{st.keterangan || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
        {/* Modal Mutasi Keluar / Pindah Sekolah / Hapus Siswa */}
        <Modal
          isOpen={isMutationModalOpen}
          onClose={() => setIsMutationModalOpen(false)}
          title="Formulir Mutasi Keluar & Hapus Siswa"
        >
          {targetMutationStudent && (
            <div className="space-y-4">
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-start gap-3">
                <div className="p-2 bg-rose-100 dark:bg-rose-900 text-rose-600 rounded-xl shrink-0">
                  <UserMinus className="w-5 h-5" />
                </div>
                <div className="text-xs">
                  <p className="font-bold text-rose-900 dark:text-rose-200">
                    {targetMutationStudent['Nama Lengkap']} ({targetMutationStudent.NISN})
                  </p>
                  <p className="text-rose-700 dark:text-rose-300 mt-0.5">
                    Rombel: <strong>Kelas {targetMutationStudent.Kelas}</strong> &bull; Tahun Ajaran: <strong>{academicYear}</strong>
                  </p>
                  <p className="text-rose-600/80 dark:text-rose-400 text-[11px] mt-1">
                    Gunakan opsi mutasi keluar jika siswa pindah sekolah/domisili agar riwayat nilainya tetap aman di arsip.
                  </p>
                </div>
              </div>

              {/* Pilihan Tindakan */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Tindakan Administrasi
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div 
                    onClick={() => setMutationType('mutasi_keluar')}
                    className={`p-3 rounded-2xl border cursor-pointer transition-all ${
                      mutationType === 'mutasi_keluar'
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-950 dark:text-indigo-200 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input 
                        type="radio" 
                        name="mutationTypeManage" 
                        checked={mutationType === 'mutasi_keluar'} 
                        onChange={() => setMutationType('mutasi_keluar')} 
                        className="text-indigo-600"
                      />
                      <span className="text-xs font-bold">Mutasi Keluar (Pindah)</span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1 pl-5">
                      Dikeluarkan dari rombel aktif, data disimpan di arsip mutasi keluar.
                    </p>
                  </div>

                  <div 
                    onClick={() => setMutationType('hapus_permanen')}
                    className={`p-3 rounded-2xl border cursor-pointer transition-all ${
                      mutationType === 'hapus_permanen'
                        ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/30 text-rose-950 dark:text-rose-200 ring-2 ring-rose-500/20'
                        : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input 
                        type="radio" 
                        name="mutationTypeManage" 
                        checked={mutationType === 'hapus_permanen'} 
                        onChange={() => setMutationType('hapus_permanen')} 
                        className="text-rose-600"
                      />
                      <span className="text-xs font-bold text-rose-600">Hapus Permanen</span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1 pl-5">
                      Hapus permanen dari database (jika terjadi kesalahan pembuatan data).
                    </p>
                  </div>
                </div>
              </div>

              {/* Alasan Mutasi */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                  Alasan Mutasi / Keterangan
                </label>
                <select
                  value={mutationReason}
                  onChange={(e) => setMutationReason(e.target.value)}
                  className="w-full text-xs p-2.5 bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl"
                >
                  <option value="Pindah Sekolah / Ikut Orang Tua ke Luar Kota">Pindah Sekolah / Ikut Orang Tua ke Luar Kota</option>
                  <option value="Pindah Domisili Tempat Tinggal">Pindah Domisili Tempat Tinggal</option>
                  <option value="Pindah ke Madrasah Ibtidaiyah (MI) / Pesantren">Pindah ke Madrasah Ibtidaiyah (MI) / Pesantren</option>
                  <option value="Mengundurkan Diri / Home Schooling">Mengundurkan Diri / Home Schooling</option>
                  <option value="Lainnya">Lainnya (Ketik Manual)</option>
                </select>
              </div>

              {mutationReason === 'Lainnya' && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Tuliskan Alasan Khusus
                  </label>
                  <Input
                    value={mutationCustomReason}
                    onChange={(e) => setMutationCustomReason(e.target.value)}
                    placeholder="Contoh: Mengikuti dinas orang tua ke luar negeri..."
                    className="text-xs"
                  />
                </div>
              )}

              {mutationType === 'mutasi_keluar' && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                    Nama Sekolah Tujuan (Opsional)
                  </label>
                  <Input
                    value={mutationTargetSchool}
                    onChange={(e) => setMutationTargetSchool(e.target.value)}
                    placeholder="Contoh: SDIT Luqman Al-Hakim Surabaya"
                    className="text-xs"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-zinc-800">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsMutationModalOpen(false)}
                  disabled={isProcessingMutation}
                >
                  Batal
                </Button>
                <Button
                  variant={mutationType === 'mutasi_keluar' ? 'primary' : 'danger'}
                  size="sm"
                  onClick={handleExecuteMutation}
                  isLoading={isProcessingMutation}
                >
                  {mutationType === 'mutasi_keluar' ? 'Konfirmasi Mutasi Keluar' : 'Hapus Siswa Permanen'}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </Shell>
  );
}
