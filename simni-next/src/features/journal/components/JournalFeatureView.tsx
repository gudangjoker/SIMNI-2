'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Shell } from '@/components/layout/Shell';
import { useAppStore } from '@/stores/app-store';
import { dbSet, dbRemove } from '@/lib/firebase/repository';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { getJakartaDateString } from '@/lib/utils/date';
import { getSubjectsForClass } from '@/lib/constants/subjects';
import {
  BookOpen,
  Plus,
  Trash2,
  CalendarDays,
  Download,
  Pencil,
  CheckCircle2,
  Coffee,
  Save,
  X,
  CalendarOff,
  Filter,
  RotateCcw,
  Printer
} from 'lucide-react';
import { exportJournalToExcel } from '@/lib/excel/reports-excel';
import { A4PreviewModal } from '@/components/ui/A4PreviewModal';

const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'] as const;
type DayName = typeof DAYS[number];
const HOURS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

const INDO_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;

function getDayInfo(dateStr: string) {
  if (!dateStr) {
    return { dayOfWeek: 1, dayName: 'Senin' as DayName, isWeekend: false, formattedDate: '' };
  }
  const d = new Date(dateStr + 'T00:00:00');
  const dayOfWeek = d.getDay(); // 0 = Minggu, 6 = Sabtu
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
  const dayName = (dayOfWeek >= 1 && dayOfWeek <= 5 ? INDO_DAYS[dayOfWeek] : 'Senin') as DayName;
  const formattedDate = d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  return { dayOfWeek, dayName, isWeekend, formattedDate };
}

export default function JournalFeatureView() {
  const { toast } = useToast();
  const activeKelas = useAppStore((state) => state.activeKelas);
  const academicYear = useAppStore((state) => state.academicYear);
  const journalMap = useAppStore((state) => state.jurnal);
  const scheduleMap = useAppStore((state) => state.jadwal);
  const setCollection = useAppStore((state) => state.setCollection);
  const currentUser = useAppStore((state) => state.currentUser);
  const settings = useAppStore((state) => state.pengaturan);

  const [isExportA4Open, setIsExportA4Open] = useState(false);

  const mapelOptions = useMemo(() => {
    return [...getSubjectsForClass(activeKelas), 'Istirahat', '-Kosong-'];
  }, [activeKelas]);

  const [activeTab, setActiveTab] = useState<'harian' | 'jadwal' | 'rekap'>('harian');

  // Form Jurnal Harian State
  const [tanggal, setTanggal] = useState(getJakartaDateString());
  const dayInfo = useMemo(() => getDayInfo(tanggal), [tanggal]);

  // Per-hour input states for the active day
  const [slotMapels, setSlotMapels] = useState<Record<string, string>>({});
  const [slotMateri, setSlotMateri] = useState<Record<string, string>>({});
  const [slotKeterangan, setSlotKeterangan] = useState<Record<string, string>>({});
  const [editingJam, setEditingJam] = useState<string | null>(null);
  const [submittingJam, setSubmittingJam] = useState<string | null>(null);

  // Jadwal Pelajaran Matrix State
  const initialSchedule = useMemo(() => {
    const initial: Record<string, string> = {};
    DAYS.forEach((d) => {
      HOURS.forEach((h) => {
        const key = `${activeKelas}_${d}_${h}`;
        if (scheduleMap[key]) {
          initial[key] = scheduleMap[key].Mapel;
        } else {
          // Check if break default
          if (h === '4') initial[key] = 'Istirahat';
          else initial[key] = mapelOptions[0] || 'Pendidikan Agama Islam';
        }
      });
    });
    return initial;
  }, [scheduleMap, activeKelas, mapelOptions]);

  const [editedSchedule, setEditedSchedule] = useState<Record<string, string>>({});
  const [prevScheduleClass, setPrevScheduleClass] = useState(activeKelas);
  if (prevScheduleClass !== activeKelas) {
    setPrevScheduleClass(activeKelas);
    setEditedSchedule({});
  }

  const localSchedule = useMemo(() => {
    return { ...initialSchedule, ...editedSchedule };
  }, [initialSchedule, editedSchedule]);

  const setLocalSchedule = (updater: React.SetStateAction<Record<string, string>>) => {
    setEditedSchedule(updater);
  };
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [filterTanggal, setFilterTanggal] = useState<string>('');

  // Journal entries for active class
  const classJournals = useMemo(() => {
    return Object.entries(journalMap)
      .map(([id, j]) => ({ id, ...j }))
      .filter((j) => j.Kelas === activeKelas)
      .sort((a, b) => new Date(b.Tanggal).getTime() - new Date(a.Tanggal).getTime());
  }, [journalMap, activeKelas]);

  // Get existing journal entry for a given hour on selected date
  const getJournalForHour = (h: string) => {
    return classJournals.find((j) => j.Tanggal === tanggal && String(j.Jam_Ke) === String(h));
  };

  // Determine Mapel for an hour slot
  const getHourMapel = (h: string) => {
    if (slotMapels[h] !== undefined) return slotMapels[h];
    const existing = getJournalForHour(h);
    if (existing) return existing.Mapel;
    const schedKey = `${activeKelas}_${dayInfo.dayName}_${h}`;
    if (localSchedule[schedKey]) return localSchedule[schedKey];
    if (h === '4') return 'Istirahat';
    return mapelOptions[0] || 'Pendidikan Agama Islam';
  };

  // Handle Save / Update Journal for a specific hour
  const handleSaveSlot = async (h: string) => {
    const mapelToSave = getHourMapel(h);
    const materiVal = (slotMateri[h] || '').trim();
    const ketVal = (slotKeterangan[h] || '').trim();

    if (!materiVal) {
      toast(`Materi pembelajaran untuk Jam Ke-${h} wajib diisi.`, 'warning');
      return;
    }

    setSubmittingJam(h);
    const journalId = `JRN_${tanggal}_${h}_${activeKelas}`;
    const payload: JournalEntry = {
      Tanggal: tanggal,
      Jam_Ke: h,
      Mapel: mapelToSave,
      Materi: materiVal,
      Keterangan: ketVal,
      Kelas: activeKelas
    };

    const res = await dbSet<JournalEntry>(`Jurnal/${journalId}`, payload, activeKelas, academicYear);
    setSubmittingJam(null);

    if (res.success) {
      setCollection('jurnal', {
        ...journalMap,
        [journalId]: payload
      });
      if (res.pending) {
        toast('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
      } else {
        toast(`Jurnal Jam Ke-${h} (${mapelToSave}) berhasil disimpan.`, 'success');
      }
      setEditingJam(null);
    } else {
      toast(res.error || 'Gagal menyimpan jurnal.', 'error');
    }
  };

  // Start Editing an existing journal slot
  const handleStartEdit = (h: string, existing: JournalEntry) => {
    setSlotMapels((prev) => ({ ...prev, [h]: existing.Mapel }));
    setSlotMateri((prev) => ({ ...prev, [h]: existing.Materi }));
    setSlotKeterangan((prev) => ({ ...prev, [h]: existing.Keterangan || '' }));
    setEditingJam(h);
  };

  // Cancel Editing
  const handleCancelEdit = (h: string) => {
    setEditingJam(null);
  };

  // Delete Journal
  const handleDeleteJournal = async (id: string, jamLabel?: string) => {
    if (!window.confirm(`Hapus entri jurnal ${jamLabel ? `Jam Ke-${jamLabel}` : ''}?`)) return;
    const res = await dbRemove(`Jurnal/${id}`, activeKelas, academicYear);
    if (res.success) {
      const next = { ...journalMap };
      delete next[id];
      setCollection('jurnal', next);
      if (res.pending) {
        toast('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
      } else {
        toast('Jurnal berhasil dihapus.', 'success');
      }
    } else {
      toast(res.error || 'Gagal menghapus jurnal.', 'error');
    }
  };

  // Schedule matrix change handler
  const handleScheduleChange = async (day: DayName, h: string, newMapel: string) => {
    const key = `${activeKelas}_${day}_${h}`;
    setLocalSchedule((prev) => ({ ...prev, [key]: newMapel }));

    const slotPayload: ScheduleSlot = {
      Hari: day,
      Jam_Ke: h,
      Mapel: newMapel,
      Kelas: activeKelas
    };

    const res = await dbSet<ScheduleSlot>(`Jadwal/${key}`, slotPayload, activeKelas, academicYear);
    if (!res.success) {
      toast(res.error || 'Gagal menyimpan jadwal.', 'error');
    } else if (res.pending) {
      toast('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
    }
  };

  // Batch Save entire schedule
  const handleSaveAllSchedule = async () => {
    setIsSavingSchedule(true);
    try {
      let anyPending = false;
      let anyError = false;
      for (const d of DAYS) {
        for (const h of HOURS) {
          const key = `${activeKelas}_${d}_${h}`;
          const currentMapel = localSchedule[key] || (h === '4' ? 'Istirahat' : mapelOptions[0]);
          const res = await dbSet<ScheduleSlot>(
            `Jadwal/${key}`,
            {
              Hari: d,
              Jam_Ke: h,
              Mapel: currentMapel,
              Kelas: activeKelas
            },
            activeKelas,
            academicYear
          );
          if (!res.success) anyError = true;
          if (res.pending) anyPending = true;
        }
      }
      setEditedSchedule({});
      if (anyError) {
        toast('Sebagian jadwal gagal disimpan.', 'error');
      } else if (anyPending) {
        toast('Tersimpan di perangkat, menunggu sinkronisasi', 'info');
      } else {
        toast('Jadwal pelajaran mingguan berhasil disimpan secara lengkap.', 'success');
      }
    } catch {
      toast('Gagal menyimpan jadwal pelajaran.', 'error');
    } finally {
      setIsSavingSchedule(false);
    }
  };

  // Export Journal to Excel
  const [isExportingJournal, setIsExportingJournal] = useState(false);

  // Filtered journals for Riwayat Jurnal
  const filteredJournals = useMemo(() => {
    if (!filterTanggal) return classJournals;
    return classJournals.filter((j) => j.Tanggal === filterTanggal);
  }, [classJournals, filterTanggal]);

  const handleExportJournal = async (journalsToExport: typeof classJournals) => {
    if (journalsToExport.length === 0) {
      toast('Belum ada riwayat jurnal yang dapat diekspor.', 'warning');
      return;
    }
    try {
      setIsExportingJournal(true);
      const blob = await exportJournalToExcel({
        journals: journalsToExport,
        activeKelas,
        academicYear
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateSuffix = filterTanggal ? `_${filterTanggal}` : '';
      a.download = `Rekap_Jurnal_Mengajar_Kelas_${activeKelas}${dateSuffix}_${academicYear.replace('/', '-')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast('Rekap jurnal mengajar berhasil diekspor ke Excel.', 'success');
    } catch (err) {
      console.error(err);
      toast('Gagal mengekspor rekap jurnal.', 'error');
    } finally {
      setIsExportingJournal(false);
    }
  };

  return (
    <Shell>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 dark:border-zinc-800 pb-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-zinc-100 tracking-tight flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Jurnal Mengajar &amp; Jadwal Pelajaran - Kelas {activeKelas}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Administrasi agenda harian pembelajaran dan jadwal pelajaran tahun ajaran {academicYear}.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-100 dark:bg-zinc-800/80 p-1 rounded-2xl">
            <button
              onClick={() => setActiveTab('harian')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'harian'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Isi Jurnal
            </button>
            <button
              onClick={() => setActiveTab('jadwal')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'jadwal'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Jadwal Pelajaran
            </button>
            <button
              onClick={() => setActiveTab('rekap')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                activeTab === 'rekap'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Riwayat Jurnal
            </button>
          </div>
        </div>

        {/* ================= TAB 1: ISI JURNAL (FULL PAGE) ================= */}
        {activeTab === 'harian' && (
          <div className="space-y-6">
            {/* Top Toolbar: Date Picker & Day Summary */}
            <div className="p-4 sm:p-5 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-full sm:w-56">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1">
                    Pilih Tanggal Mengajar
                  </label>
                  <input
                    type="date"
                    value={tanggal}
                    onChange={(e) => setTanggal(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-100 font-semibold focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  />
                </div>

                <div className="pt-1 sm:pt-4">
                  <span className="text-xs font-bold text-slate-900 dark:text-zinc-100 block">
                    {dayInfo.formattedDate || tanggal}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Kelas: <strong className="text-indigo-600 dark:text-indigo-400">{activeKelas}</strong> | Semester: 2
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTanggal(getJakartaDateString())}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 hover:bg-slate-200 dark:hover:bg-zinc-700 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('rekap')}
                  className="px-3 py-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                >
                  Lihat Riwayat &rarr;
                </button>
              </div>
            </div>

            {/* IF WEEKEND (SABTU / MINGGU) -> TAMPILKAN HARI LIBUR */}
            {dayInfo.isWeekend ? (
              <div className="p-12 bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl shadow-sm text-center flex flex-col items-center justify-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-inner">
                  <CalendarOff className="w-8 h-8" />
                </div>
                <div className="max-w-md space-y-2">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
                    Hari Libur ({dayInfo.dayOfWeek === 6 ? 'Sabtu' : 'Minggu'})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                    Sekolah beroperasi hari Senin s/d Jumat. Hari Sabtu dan Minggu adalah hari libur sekolah sehingga form isian jurnal harian dinonaktifkan.
                  </p>
                  <p className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium pt-2">
                    Silakan pilih tanggal pada hari kerja (Senin - Jumat) melalui pemilih tanggal di atas untuk mengisi atau memperbarui jurnal mengajar.
                  </p>
                </div>
              </div>
            ) : (
              /* IF WEEKDAY (SENIN - JUMAT) -> FORM ISIAN JURNAL FULL PAGE */
              <div className="space-y-4">
                <div className="flex items-center justify-between px-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    Daftar Jam Mengajar — {dayInfo.dayName}, {tanggal}
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    Maksimal 10 jam pelajaran per hari
                  </span>
                </div>

                <div className="space-y-3">
                  {HOURS.map((h) => {
                    const existing = getJournalForHour(h);
                    const currentMapel = getHourMapel(h);
                    const isBreak = currentMapel === 'Istirahat';
                    const isEditing = editingJam === h;

                    return (
                      <div
                        key={h}
                        className={`p-4 sm:p-5 rounded-2xl border transition-all ${
                          isBreak
                            ? 'bg-amber-50/40 dark:bg-amber-950/10 border-amber-200/80 dark:border-amber-900/40'
                            : existing && !isEditing
                            ? 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 shadow-sm'
                            : 'bg-white dark:bg-zinc-900 border-indigo-200 dark:border-indigo-900/60 shadow-md ring-1 ring-indigo-500/10'
                        }`}
                      >
                        {/* Row Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-zinc-800">
                          <div className="flex items-center gap-3">
                            <span className="px-2.5 py-1 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold font-mono text-xs rounded-lg">
                              Jam Ke-{h}
                            </span>

                            {/* Dropdown Mata Pelajaran */}
                            <div className="flex items-center gap-2">
                              <label className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                                Mapel:
                              </label>
                              <select
                                value={currentMapel}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setSlotMapels((prev) => ({ ...prev, [h]: val }));
                                }}
                                disabled={existing && !isEditing}
                                className="px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-zinc-100 bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg focus:ring-2 focus:ring-indigo-500 disabled:opacity-80 disabled:cursor-not-allowed shadow-sm"
                              >
                                {mapelOptions.map((m) => (
                                  <option
                                    key={m}
                                    value={m}
                                    className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 font-medium"
                                  >
                                    {m}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {/* Status Badges & Action Buttons */}
                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            {isBreak ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-bold text-xs rounded-xl border border-amber-200 dark:border-amber-800">
                                <Coffee className="w-3.5 h-3.5" /> Jam Istirahat
                              </span>
                            ) : existing && !isEditing ? (
                              <>
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold text-xs rounded-xl border border-emerald-200 dark:border-emerald-800">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Jurnal telah diisi
                                </span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleStartEdit(h, existing)}
                                  className="text-xs h-7 px-2.5 text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                                >
                                  <Pencil className="w-3 h-3 mr-1" /> Edit Jurnal
                                </Button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteJournal(existing.id, h)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                  title="Hapus Entri Jurnal"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                {isEditing && (
                                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] rounded-lg border border-indigo-200 dark:border-indigo-800">
                                    Mode Edit
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Content Area */}
                        {isBreak ? (
                          /* KECUALI ISTIRAHAT: TIDAK ADA KOLOM PENGISIAN */
                          <div className="mt-3 p-3.5 bg-amber-50/60 dark:bg-amber-950/20 border border-dashed border-amber-300 dark:border-amber-800/60 rounded-xl flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
                            <span className="flex items-center gap-2">
                              <Coffee className="w-4 h-4 text-amber-600" />
                              Waktu Istirahat — Tidak ada kolom isian jurnal pada jam ini.
                            </span>
                            <span className="text-[11px] text-amber-600/80 dark:text-amber-400/80 italic">
                              Bebas Pengisian
                            </span>
                          </div>
                        ) : existing && !isEditing ? (
                          /* VIEW MODE (SUDAH DIISI) */
                          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                            <div className="p-3 bg-slate-50 dark:bg-zinc-800/50 rounded-xl border border-slate-100 dark:border-zinc-800/80">
                              <span className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400 mb-1">
                                Materi Pokok / Pembahasan:
                              </span>
                              <p className="font-semibold text-slate-900 dark:text-zinc-100 whitespace-pre-wrap">
                                {existing.Materi}
                              </p>
                            </div>

                            <div className="p-3 bg-slate-50 dark:bg-zinc-800/50 rounded-xl border border-slate-100 dark:border-zinc-800/80">
                              <span className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400 mb-1">
                                Keterangan &amp; Refleksi Kelas:
                              </span>
                              <p className="text-slate-600 dark:text-zinc-300 italic whitespace-pre-wrap">
                                {existing.Keterangan || '-'}
                              </p>
                            </div>
                          </div>
                        ) : (
                          /* FORM INPUT / EDIT MODE */
                          <div className="mt-3 space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                                  Materi Pokok / Pembahasan <span className="text-rose-500">*</span>
                                </label>
                                <textarea
                                  rows={2}
                                  value={slotMateri[h] !== undefined ? slotMateri[h] : (existing?.Materi || '')}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSlotMateri((prev) => ({ ...prev, [h]: val }));
                                  }}
                                  placeholder="Contoh: Menyimak kisah teladan, operasi hitung pecahan..."
                                  className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500 font-medium"
                                  required
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-slate-700 dark:text-zinc-300 mb-1">
                                  Keterangan &amp; Refleksi Kelas
                                </label>
                                <textarea
                                  rows={2}
                                  value={slotKeterangan[h] !== undefined ? slotKeterangan[h] : (existing?.Keterangan || '')}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    setSlotKeterangan((prev) => ({ ...prev, [h]: val }));
                                  }}
                                  placeholder="Contoh: Siswa aktif berdiskusi, pembelajaran tuntas..."
                                  className="w-full px-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-slate-300 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-100 focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                              {isEditing && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => handleCancelEdit(h)}
                                  className="text-xs h-8"
                                >
                                  <X className="w-3.5 h-3.5 mr-1" /> Batal Edit
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                onClick={() => handleSaveSlot(h)}
                                isLoading={submittingJam === h}
                                className="text-xs h-8 shadow-sm"
                              >
                                <Save className="w-3.5 h-3.5 mr-1.5" />
                                {isEditing ? 'Simpan Perubahan' : 'Simpan Jurnal'}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= TAB 2: JADWAL PELAJARAN ================= */}
        {activeTab === 'jadwal' && (
          <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl p-6 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-indigo-500" /> Jadwal Pelajaran - Kelas {activeKelas}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Atur jadwal mata pelajaran mingguan untuk menyelaraskan agenda harian jurnal mengajar secara otomatis.
                </p>
              </div>

              <Button
                variant="primary"
                size="sm"
                onClick={handleSaveAllSchedule}
                isLoading={isSavingSchedule}
                className="text-xs h-8 shadow-sm self-start sm:self-auto"
              >
                <Save className="w-3.5 h-3.5 mr-1.5" /> Simpan Seluruh Jadwal
              </Button>
            </div>

            <div className="overflow-x-auto touch-pan-x overscroll-contain">
              <table className="w-full text-left text-xs border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden shadow-sm">
                <thead className="bg-slate-50 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-200 uppercase font-bold text-[11px] sticky top-0 z-20">
                  <tr>
                    <th className="px-3 py-3 text-center border-r border-slate-200 dark:border-zinc-800 w-16 bg-slate-100/90 dark:bg-zinc-800 sticky left-0 z-30 shadow-xs">
                      Jam
                    </th>
                    {DAYS.map((d) => (
                      <th
                        key={d}
                        className="px-3 py-3 border-r border-slate-200 dark:border-zinc-800 last:border-0 text-center tracking-wider"
                      >
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {HOURS.map((h) => (
                    <tr key={h} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/30">
                      <td className="px-3 py-2 text-center font-bold text-slate-500 dark:text-zinc-400 bg-slate-50/90 dark:bg-zinc-900 border-r border-slate-200 dark:border-zinc-800 font-mono text-xs sticky left-0 z-10 shadow-xs">
                        Jam {h}
                      </td>
                      {DAYS.map((d) => {
                        const schedKey = `${activeKelas}_${d}_${h}`;
                        const currentVal = localSchedule[schedKey] || (h === '4' ? 'Istirahat' : mapelOptions[0]);
                        const isBreak = currentVal === 'Istirahat';

                        return (
                          <td
                            key={d}
                            className={`p-1.5 border-r border-slate-200 dark:border-zinc-800 last:border-0 ${
                              isBreak ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                            }`}
                          >
                            <select
                              value={currentVal}
                              onChange={(e) => handleScheduleChange(d, h, e.target.value)}
                              className={`w-full px-2 py-1.5 text-xs font-semibold rounded-lg border focus:ring-2 focus:ring-indigo-500 shadow-sm transition ${
                                isBreak
                                  ? 'bg-amber-100/70 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                                  : 'bg-white dark:bg-zinc-800 text-slate-800 dark:text-zinc-100 border-slate-200 dark:border-zinc-700'
                              }`}
                            >
                              {mapelOptions.map((m) => (
                                <option
                                  key={m}
                                  value={m}
                                  className="bg-white dark:bg-zinc-900 text-slate-800 dark:text-zinc-100 font-medium"
                                >
                                  {m}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================= TAB 3: RIWAYAT JURNAL (DENGAN DATE PICKER) ================= */}
        {activeTab === 'rekap' && (
          <div className="bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 rounded-3xl overflow-hidden shadow-sm space-y-0">
            {/* Filter Toolbar with Date Picker */}
            <div className="p-5 border-b border-slate-100 dark:border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50/50 dark:bg-zinc-800/30">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="w-full sm:w-56">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1 flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-indigo-500" /> Filter per Tanggal (Picker)
                  </label>
                  <input
                    type="date"
                    value={filterTanggal}
                    onChange={(e) => setFilterTanggal(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 rounded-xl text-slate-800 dark:text-zinc-100 font-semibold focus:ring-2 focus:ring-indigo-500 cursor-pointer shadow-sm"
                  />
                </div>

                <div className="flex items-center gap-1.5 self-end sm:self-auto pt-1 sm:pt-4">
                  <button
                    type="button"
                    onClick={() => setFilterTanggal(getJakartaDateString())}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-zinc-300 bg-white dark:bg-zinc-800 hover:bg-slate-100 border border-slate-200 dark:border-zinc-700 rounded-xl transition cursor-pointer"
                  >
                    Hari Ini
                  </button>
                  {filterTanggal && (
                    <button
                      type="button"
                      onClick={() => setFilterTanggal('')}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 rounded-xl transition cursor-pointer"
                    >
                      Tampilkan Semua
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3">
                <span className="text-xs text-slate-500 dark:text-zinc-400 font-medium">
                  {filterTanggal
                    ? `Ditemukan ${filteredJournals.length} entri tanggal ${filterTanggal}`
                    : `Total: ${filteredJournals.length} entri jurnal`}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsExportA4Open(true)}
                  disabled={filteredJournals.length === 0}
                  className="text-xs h-8 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/30"
                  title="Pratinjau cetak rekap jurnal mengajar dalam format lembar A4 Landscape"
                >
                  <Printer className="w-3.5 h-3.5 mr-1.5" /> Pratinjau A4
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => handleExportJournal(filteredJournals)}
                  isLoading={isExportingJournal}
                  disabled={filteredJournals.length === 0}
                  className="text-xs h-8"
                >
                  <Download className="w-3.5 h-3.5 mr-1.5" /> Ekspor Jurnal (Excel)
                </Button>
              </div>
            </div>

            {/* Riwayat Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-zinc-800/60 border-b border-slate-200/80 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 font-bold uppercase text-[11px]">
                  <tr>
                    <th className="px-4 py-3 w-12 text-center">No</th>
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3 text-center">Jam</th>
                    <th className="px-4 py-3">Mata Pelajaran</th>
                    <th className="px-4 py-3">Materi Pembelajaran</th>
                    <th className="px-4 py-3">Refleksi / Keterangan</th>
                    <th className="px-4 py-3 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {filteredJournals.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-slate-400">
                        Belum ada data jurnal mengajar {filterTanggal ? `pada tanggal ${filterTanggal}` : 'di kelas ini'}.
                      </td>
                    </tr>
                  ) : (
                    filteredJournals.map((j, idx) => (
                      <tr key={j.id} className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/30">
                        <td className="px-4 py-3 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-zinc-400 whitespace-nowrap">
                          {j.Tanggal}
                        </td>
                        <td className="px-4 py-3 text-center font-bold font-mono">
                          <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 rounded">
                            Jam {j.Jam_Ke}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-zinc-100">
                          {j.Mapel}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-zinc-300 max-w-xs break-words">
                          {j.Materi}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-zinc-400 italic max-w-xs break-words">
                          {j.Keterangan || '-'}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => {
                                setTanggal(j.Tanggal);
                                setActiveTab('harian');
                                handleStartEdit(j.Jam_Ke, j);
                              }}
                              className="p-1.5 text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg cursor-pointer"
                              title="Edit Jurnal Ini"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteJournal(j.id, j.Jam_Ke)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                              title="Hapus Jurnal"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal A4 Preview: Rekap Jurnal Pembelajaran */}
      <A4PreviewModal
        isOpen={isExportA4Open}
        onClose={() => setIsExportA4Open(false)}
        title="Pratinjau Kertas A4 - Rekap Jurnal Mengajar"
        subtitle={`Kelas ${activeKelas} • ${filterTanggal ? `Tanggal: ${filterTanggal}` : `Tahun Ajaran: ${academicYear}`}`}
        defaultOrientation="landscape"
        kopData={{
          namaYayasan: settings?.nama_yayasan,
          namaSekolah: settings?.nama_sekolah,
          alamat: `Kecamatan ${settings?.kota || 'Cileunyi'} • Izin: ${settings?.nomor_izin || '-'}`,
          akreditasi: settings?.status_akreditasi,
          judulDokumen: `REKAPITULASI JURNAL MENGAJAR GURU - KELAS ${activeKelas}`,
          subjudulDokumen: `${filterTanggal ? `Hari/Tanggal: ${filterTanggal}` : `Tahun Pelajaran ${academicYear}`}`
        }}
        signatureData={{
          kota: settings?.kota || 'Bandung',
          tanggal: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
          jabatanKiri: 'Mengetahui, Kepala Sekolah',
          namaKiri: settings?.kepala_sekolah || 'Kepala Sekolah, S.Pd., Gr.',
          nipKiri: settings?.nuks_kepala_sekolah || '-',
          jabatanKanan: 'Guru Kelas / Pengampu',
          namaKanan: settings?.wali_kelas || currentUser?.name || 'Guru Pengampu',
          nipKanan: settings?.nuptk_wali_kelas || '-'
        }}
        primaryAction={{
          label: 'Unduh Excel (.xlsx)',
          icon: <Download className="w-4 h-4" />,
          onClick: () => handleExportJournal(filteredJournals),
          isLoading: isExportingJournal
        }}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between text-[11px] text-slate-600 border-b border-slate-200 pb-2">
            <div>
              <p><strong>Kelas / Rombel:</strong> Kelas {activeKelas}</p>
              <p><strong>Guru Pengampu:</strong> {settings?.wali_kelas || currentUser?.name || '-'}</p>
            </div>
            <div className="text-right">
              <p><strong>Total Jurnal Tercatat:</strong> {filteredJournals.length} Entri</p>
              <p><strong>Filter Tanggal:</strong> {filterTanggal || 'Semua Tanggal'}</p>
            </div>
          </div>

          <table className="w-full border-collapse border border-slate-900 text-[10px]">
            <thead className="bg-slate-100 text-slate-900 font-bold">
              <tr>
                <th className="border border-slate-900 px-2 py-1.5 text-center w-8">No</th>
                <th className="border border-slate-900 px-2 py-1.5 text-center w-24">Tanggal</th>
                <th className="border border-slate-900 px-2 py-1.5 text-center w-16">Jam Ke-</th>
                <th className="border border-slate-900 px-2 py-1.5 text-left w-40">Mata Pelajaran</th>
                <th className="border border-slate-900 px-3 py-1.5 text-left">Materi Pembelajaran</th>
                <th className="border border-slate-900 px-3 py-1.5 text-left w-48">Keterangan / Refleksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400">
              {filteredJournals.map((j, idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                  <td className="border border-slate-900 px-2 py-1 text-center font-mono">{idx + 1}</td>
                  <td className="border border-slate-900 px-2 py-1 text-center font-mono font-semibold">{j.Tanggal}</td>
                  <td className="border border-slate-900 px-2 py-1 text-center font-bold font-mono">Ke-{j.Jam_Ke}</td>
                  <td className="border border-slate-900 px-2 py-1 font-semibold">{j.Mapel}</td>
                  <td className="border border-slate-900 px-3 py-1">{j.Materi}</td>
                  <td className="border border-slate-900 px-3 py-1 text-slate-700">{j.Keterangan || '-'}</td>
                </tr>
              ))}
              {filteredJournals.length === 0 && (
                <tr>
                  <td colSpan={6} className="border border-slate-900 px-4 py-8 text-center text-slate-400 italic">
                    Belum ada data jurnal mengajar yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </A4PreviewModal>
    </Shell>
  );
}
