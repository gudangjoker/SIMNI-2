import { ClassId, UserSession } from '@/types/auth';
import { SchoolSettings } from '@/types/settings';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';
import { AttendanceRecord } from '@/types/attendance';
import { Grade, LearningObjective } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Note } from '@/types/note';
import { DocumentAsset } from '@/types/document';
import { AppState, useAppStore } from '@/stores/app-store';
import { saveOfflineSnapshot } from '@/lib/cache/offline-cache';
import { 
  saveStoredAccounts, 
  saveStoredProposals, 
  saveStoredAlumni, 
  saveStoredMutations 
} from '../auth/access-policy';

// ---------------------------------------------------------------------
// 1. Tipe Data Struktur Cadangan Lokal Kelas
// ---------------------------------------------------------------------
export interface ClassBackupPayload {
  signature: 'SIMNI_CLASS_BACKUP_V1';
  exportedAt: string;
  exportedBy: string;
  classId: ClassId;
  allowAnyClass?: boolean;
  sourceClassName?: string;
  academicYear: string;
  data: {
    pengaturan?: SchoolSettings;
    students: Record<string, Student>;
    presensi: Record<string, AttendanceRecord>;
    mapelTP: Record<string, LearningObjective>;
    nilaiTP: Record<string, Grade>;
    jurnal: Record<string, JournalEntry>;
    catatan: Record<string, Note>;
    jadwal?: Record<string, ScheduleSlot>;
    dokumen?: Record<string, DocumentAsset>;
  };
  summary: {
    totalSiswa: number;
    totalPresensi: number;
    totalNilai: number;
    totalJurnal: number;
    totalCatatan: number;
    totalDokumen?: number;
  };
}

// ---------------------------------------------------------------------
// 2. Tipe Data Struktur Cadangan Master Database (Superuser)
// ---------------------------------------------------------------------
export interface MasterBackupPayload {
  signature: 'SIMNI_MASTER_FULL_BACKUP_V1';
  exportedAt: string;
  exportedBy: string;
  institution: string;
  activeAcademicYear: string;
  data: {
    accounts: UserSession[];
    proposals: StudentPromotionProposal[];
    alumni: AlumniRecord[];
    mutations: StudentMutationRecord[];
    pengaturan: SchoolSettings;
    // Snapshot seluruh workspace kelas lokal
    workspaces: Record<string, unknown>;
  };
  summary: {
    totalAccounts: number;
    totalProposals: number;
    totalAlumni: number;
    totalMutations: number;
    totalWorkspacesRecorded: number;
  };
}

// ---------------------------------------------------------------------
// Helper Konversi Format Legacy SIMNI PWA Backup (v2) -> SIMNI PRO V1
// ---------------------------------------------------------------------
function normalizeDateWIB(rawDate: unknown): string {
  if (!rawDate) return '';
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

export function convertLegacyPwaBackupToClassBackup(
  raw: Record<string, unknown>,
  targetClassId: ClassId
): ClassBackupPayload {
  const db = (raw.database && typeof raw.database === 'object' ? raw.database : {}) as Record<string, Record<string, unknown>>;
  const academicYear = typeof raw.academicYear === 'string' && /^\d{4}-\d{4}$/.test(raw.academicYear)
    ? raw.academicYear
    : '2026-2027';

  // 1. Pengaturan
  const rawPengaturan = (db.Pengaturan && typeof db.Pengaturan === 'object' ? db.Pengaturan : {}) as Record<string, unknown>;
  const oldIdentitas = (rawPengaturan.Identitas && typeof rawPengaturan.Identitas === 'object'
    ? rawPengaturan.Identitas
    : rawPengaturan) as Record<string, unknown>;

  let akreditasi = String(oldIdentitas.status_akreditasi || 'A').trim();
  if (akreditasi.includes('"A"') || akreditasi.toUpperCase().includes('TERAKREDITASI A')) {
    akreditasi = 'A';
  }

  const pengaturan: SchoolSettings = {
    nama_aplikasi: String(oldIdentitas.nama_aplikasi || 'SIMNI Administrasi Kelas'),
    tahun_pelajaran: String(oldIdentitas.tahun_pelajaran || academicYear),
    nama_yayasan: String(oldIdentitas.nama_yayasan || 'Yayasan Sosial dan Pendidikan Bina Muda'),
    nama_sekolah: String(oldIdentitas.nama_sekolah || 'SDIT Bina Muda Cicalengka'),
    status_akreditasi: akreditasi,
    kota: String(oldIdentitas.kota || 'Cicalengka'),
    nomor_izin: String(oldIdentitas.nomor_izin || 'No.421.2/1143-Disdikbud/2011'),
    wali_kelas: String(oldIdentitas.nama_wali_kelas || oldIdentitas.wali_kelas || ''),
    nuptk_wali_kelas: String(oldIdentitas.nuptk_wali_kelas || '')
  };

  // 2. Siswa
  const students: Record<string, Student> = {};
  const nameToNisn: Record<string, string> = {};
  for (const [key, val] of Object.entries(db.Siswa || {})) {
    if (!val || typeof val !== 'object') continue;
    const s = val as Record<string, unknown>;
    const nisn = String(s.NISN || key).trim();
    if (!/^\d{10}$/.test(nisn)) continue;
    const namaLengkap = String(s['Nama Lengkap'] || s.nama || '').trim();
    const panggilan = String(s['Nama Panggilan'] || s.Panggilan || '').trim();
    const kelompok = String(s.Kelompok || s.kelompok || '').trim();
    const rawFoto = String(s['Foto URL'] || s.foto || '').trim();
    const isDummyDriveFoto = rawFoto.includes('1m6oV00t1p9F5kM2G_hW4sY6rJ7c8X9xZ');

    students[nisn] = {
      ID_Siswa: `SISWA_${nisn}`,
      NISN: nisn,
      'Nama Lengkap': namaLengkap,
      ...(panggilan ? { Panggilan: panggilan } : {}),
      Kelas: targetClassId,
      ...(kelompok ? { Kelompok: kelompok } : {}),
      ...(rawFoto && !isDummyDriveFoto ? { foto: rawFoto } : {}),
      status: 'aktif'
    };
    if (namaLengkap) {
      nameToNisn[namaLengkap.toLowerCase()] = nisn;
    }
  }

  // 3. Presensi
  const presensi: Record<string, AttendanceRecord> = {};
  for (const [, val] of Object.entries(db.Presensi || {})) {
    if (!val || typeof val !== 'object') continue;
    const p = val as Record<string, unknown>;
    const tanggal = normalizeDateWIB(p.Tanggal || p.tanggal);
    const namaRaw = String(p['Nama Lengkap'] || p.Nama || p.nama || '').trim();
    let nisn = String(p.NISN || p.nisn || '').trim();
    if (!/^\d{10}$/.test(nisn) && namaRaw) {
      nisn = nameToNisn[namaRaw.toLowerCase()] || '';
    }
    if (!tanggal || !/^\d{10}$/.test(nisn)) continue;

    const studentObj = students[nisn];
    const namaLengkap = studentObj ? studentObj['Nama Lengkap'] : namaRaw;
    const rawStatus = String(p.Status || p.status || 'Hadir').trim();
    const validStatus: AttendanceRecord['Status'] =
      rawStatus === 'Sakit' || rawStatus === 'Izin' || rawStatus === 'Alpa' ? rawStatus : 'Hadir';

    presensi[`${tanggal}_${nisn}`] = {
      Tanggal: tanggal,
      NISN: nisn,
      'Nama Lengkap': namaLengkap,
      Status: validStatus,
      Kelas: targetClassId
    };
  }

  // 4. Mapel_TP
  const mapelTP: Record<string, LearningObjective> = {};
  const kodeTpToId: Record<string, { tpId: string; mapel: string }> = {};
  for (const [oldKey, val] of Object.entries(db.Mapel_TP || {})) {
    if (!val || typeof val !== 'object') continue;
    const tp = val as Record<string, unknown>;
    const kodeTp = String(tp.kode_tp || oldKey).trim();
    const rawIdMapel = String(tp.ID_mapel || '').trim();
    // Jika ID_mapel unik (bukan 'MAP-001' bersama), gunakan ID_mapel asli atau kode_tp yang dinormalisasi
    const tpId =
      rawIdMapel && !/^MAP-\d+$/i.test(rawIdMapel)
        ? rawIdMapel.replace(/[^a-zA-Z0-9_-]/g, '_')
        : kodeTp.replace(/[^a-zA-Z0-9_-]/g, '_');
    const mapel = String(tp.mapel || 'Matematika').trim();
    const semester: '1' | '2' = String(tp.semester || '1') === '2' ? '2' : '1';
    const deskripsi = String(tp.deskripsi || tp.deskripsi_tp || kodeTp).trim();
    const bab =
      typeof tp.bab === 'string' && tp.bab
        ? tp.bab
        : typeof tp.chapterNumber === 'number'
        ? `Bab ${tp.chapterNumber}`
        : 'Bab 1';

    mapelTP[tpId] = {
      ID_mapel: tpId,
      kode_tp: kodeTp,
      mapel,
      bab,
      semester,
      deskripsi
    };
    kodeTpToId[kodeTp.toLowerCase()] = { tpId, mapel };
    kodeTpToId[tpId.toLowerCase()] = { tpId, mapel };
    kodeTpToId[oldKey.toLowerCase()] = { tpId, mapel };
  }

  // 5. Nilai_TP
  const nilaiTP: Record<string, Grade> = {};
  for (const [oldKey, val] of Object.entries(db.Nilai_TP || {})) {
    if (!val || typeof val !== 'object') continue;
    const g = val as Record<string, unknown>;
    const nisn = String(g.NISN || '').trim();
    if (!/^\d{10}$/.test(nisn)) continue;

    const rawKode = String(g.learningObjectiveId || g.Deskripsi_TP || g.kode_tp || '').trim();
    if (!rawKode) continue;
    const matchedTp =
      kodeTpToId[rawKode.toLowerCase()] ||
      kodeTpToId[rawKode.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase()];

    const learningObjectiveId = matchedTp
      ? matchedTp.tpId
      : rawKode.replace(/[^a-zA-Z0-9_-]/g, '_') || oldKey;
    const mapel = String(g.mapel || (matchedTp ? matchedTp.mapel : 'Matematika'));
    const studentObj = students[nisn];
    const namaLengkap = studentObj
      ? studentObj['Nama Lengkap']
      : String(g['Nama Lengkap'] || g.nama || '').trim();
    const numNilai = Number(g.nilai ?? 0);

    nilaiTP[`${nisn}_${learningObjectiveId}`] = {
      NISN: nisn,
      learningObjectiveId,
      nilai: isNaN(numNilai) ? 0 : Math.min(100, Math.max(0, numNilai)),
      mapel,
      Kelas: targetClassId,
      'Nama Lengkap': namaLengkap
    };
  }

  // 6. Jurnal
  const jurnal: Record<string, JournalEntry> = {};
  for (const [, val] of Object.entries(db.Jurnal || {})) {
    if (!val || typeof val !== 'object') continue;
    const j = val as Record<string, unknown>;
    const tanggal = normalizeDateWIB(j.Tanggal || j.tanggal);
    const jamKe = String(j.Jam_Ke ?? j.jam_ke ?? '1').trim();
    const mapel = String(j.Mapel || j.mapel || '').trim();
    const materi = String(j.Materi || j.materi || '').trim();
    const keterangan = String(j.Keterangan || j.keterangan || '').trim();
    if (!tanggal || !mapel || !materi) continue;

    const jId = `JRN_${tanggal}_${jamKe}_${targetClassId}`;
    jurnal[jId] = {
      Tanggal: tanggal,
      Jam_Ke: jamKe,
      Mapel: mapel,
      Materi: materi,
      Keterangan: keterangan,
      Kelas: targetClassId
    };
  }

  // 7. Jadwal
  const jadwal: Record<string, ScheduleSlot> = {};
  const validDays: ScheduleSlot['Hari'][] = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
  for (const [, val] of Object.entries(db.Jadwal || {})) {
    if (!val || typeof val !== 'object') continue;
    const s = val as Record<string, unknown>;
    const hari = String(s.Hari || s.hari || '').trim() as ScheduleSlot['Hari'];
    if (!validDays.includes(hari)) continue;
    const jamKe = String(s.Jam_Ke ?? s.jam_ke ?? '').trim();
    const mapel = String(s.Mapel || s.mapel || '').trim();
    if (!jamKe || !mapel) continue;

    jadwal[`${targetClassId}_${hari}_${jamKe}`] = {
      Hari: hari,
      Jam_Ke: jamKe,
      Mapel: mapel,
      Kelas: targetClassId
    };
  }

  // 8. Catatan
  const catatan: Record<string, Note> = {};
  for (const [, val] of Object.entries(db.Catatan || {})) {
    if (!val || typeof val !== 'object') continue;
    const c = val as Record<string, unknown>;
    const tanggal = normalizeDateWIB(c.Tanggal || c.tanggal);
    const nisn = String(c.NISN || '').trim();
    if (!tanggal || !/^\d{10}$/.test(nisn)) continue;
    const studentObj = students[nisn];
    const namaLengkap = studentObj
      ? studentObj['Nama Lengkap']
      : String(c['Nama Lengkap'] || c.Nama || c.nama || '').trim();
    const isiCatatan = String(c.Catatan || c.catatan || '').trim();
    if (!isiCatatan) continue;

    catatan[`${tanggal}_${nisn}`] = {
      Tanggal: tanggal,
      NISN: nisn,
      'Nama Lengkap': namaLengkap,
      Catatan: isiCatatan,
      Kelas: targetClassId
    };
  }

  // 9. Dokumen
  const dokumen: Record<string, DocumentAsset> = {};
  const validDocCategories: DocumentAsset['Kategori'][] = [
    'Modul Ajar',
    'RPP',
    'LKPD',
    'Silabus',
    'Administrasi Kelas',
    'Media Ajar',
    'Lainnya'
  ];
  for (const [oldKey, val] of Object.entries(db.Dokumen || {})) {
    if (!val || typeof val !== 'object') continue;
    const d = val as Record<string, unknown>;
    const idDoc = String(d.ID_dokumen || d.Id_doc || oldKey).trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    const nama = String(d.Nama || d.nama_file || 'Dokumen Kelas').trim();
    const rawKat = String(d.Kategori || d.kategori || 'Lainnya').trim() as DocumentAsset['Kategori'];
    const kategori: DocumentAsset['Kategori'] = validDocCategories.includes(rawKat) ? rawKat : 'Lainnya';
    const urlFile = String(d.url_file || '').trim();
    if (!urlFile.startsWith('https://')) continue;

    dokumen[idDoc] = {
      ID_dokumen: idDoc,
      Nama: nama,
      Kategori: kategori,
      Deskripsi: String(d.Deskripsi || `Diimpor dari cadangan SIMNI (${kategori})`),
      url_file: urlFile,
      public_id: String(d.public_id || d.file_id_drive || idDoc),
      bytes: typeof d.bytes === 'number' ? d.bytes : 0
    };
  }

  return {
    signature: 'SIMNI_CLASS_BACKUP_V1',
    exportedAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    exportedBy: pengaturan.wali_kelas || 'Guru Kelas',
    classId: targetClassId,
    allowAnyClass: true,
    sourceClassName: typeof raw.className === 'string' ? raw.className : undefined,
    academicYear,
    data: {
      pengaturan,
      students,
      presensi,
      mapelTP,
      nilaiTP,
      jurnal,
      catatan,
      jadwal,
      dokumen
    },
    summary: {
      totalSiswa: Object.keys(students).length,
      totalPresensi: Object.keys(presensi).length,
      totalNilai: Object.keys(nilaiTP).length,
      totalJurnal: Object.keys(jurnal).length,
      totalCatatan: Object.keys(catatan).length,
      totalDokumen: Object.keys(dokumen).length
    }
  };
}

function adaptClassBackupToTargetClass(
  payload: ClassBackupPayload,
  targetClassId: ClassId
): ClassBackupPayload {
  if (payload.classId === targetClassId) return payload;

  const students: Record<string, Student> = {};
  for (const [k, s] of Object.entries(payload.data.students || {})) {
    students[k] = { ...s, Kelas: targetClassId };
  }

  const presensi: Record<string, AttendanceRecord> = {};
  for (const [k, p] of Object.entries(payload.data.presensi || {})) {
    presensi[k] = { ...p, Kelas: targetClassId };
  }

  const nilaiTP: Record<string, Grade> = {};
  for (const [k, g] of Object.entries(payload.data.nilaiTP || {})) {
    nilaiTP[k] = { ...g, Kelas: targetClassId };
  }

  const jurnal: Record<string, JournalEntry> = {};
  for (const [, j] of Object.entries(payload.data.jurnal || {})) {
    const jId = `JRN_${j.Tanggal}_${j.Jam_Ke}_${targetClassId}`;
    jurnal[jId] = { ...j, Kelas: targetClassId };
  }

  const jadwal: Record<string, ScheduleSlot> = {};
  for (const [, s] of Object.entries(payload.data.jadwal || {})) {
    jadwal[`${targetClassId}_${s.Hari}_${s.Jam_Ke}`] = { ...s, Kelas: targetClassId };
  }

  const catatan: Record<string, Note> = {};
  for (const [k, c] of Object.entries(payload.data.catatan || {})) {
    catatan[k] = { ...c, Kelas: targetClassId };
  }

  return {
    ...payload,
    classId: targetClassId,
    data: {
      ...payload.data,
      students,
      presensi,
      nilaiTP,
      jurnal,
      jadwal,
      catatan
    }
  };
}

// ---------------------------------------------------------------------
// 3. Fungsi Helper Pencadangan Lokal Kelas
// ---------------------------------------------------------------------
export function exportClassBackupJson(
  classId: ClassId,
  academicYear: string,
  currentUser: UserSession,
  state: AppState
): void {
  // Filter siswa untuk kelas aktif
  const classStudents: Record<string, Student> = {};
  Object.values(state.students).forEach((s) => {
    if (s.Kelas === classId) {
      classStudents[s.NISN] = s;
    }
  });

  const payload: ClassBackupPayload = {
    signature: 'SIMNI_CLASS_BACKUP_V1',
    exportedAt: new Date().toISOString(),
    exportedBy: currentUser.name,
    classId,
    academicYear,
    data: {
      pengaturan: state.pengaturan,
      students: classStudents,
      presensi: state.presensi,
      mapelTP: state.mapelTP,
      nilaiTP: state.nilaiTP,
      jurnal: state.jurnal,
      catatan: state.catatan,
      jadwal: state.jadwal,
      dokumen: state.dokumen
    },
    summary: {
      totalSiswa: Object.keys(classStudents).length,
      totalPresensi: Object.keys(state.presensi).length,
      totalNilai: Object.keys(state.nilaiTP).length,
      totalJurnal: Object.keys(state.jurnal).length,
      totalCatatan: Object.keys(state.catatan).length,
      totalDokumen: Object.keys(state.dokumen || {}).length
    }
  };

  const filename = `SIMNI_Backup_Kelas_${classId}_${academicYear.replace(/[/\\?%*:|"<>]/g, '-')}_${Date.now()}.json`;
  downloadJsonFile(payload, filename);
}

export function parseAndValidateClassBackup(
  jsonText: string,
  expectedClassId: ClassId
): { valid: boolean; payload?: ClassBackupPayload; error?: string } {
  try {
    const obj = JSON.parse(jsonText);
    if (!obj || typeof obj !== 'object') {
      return { valid: false, error: 'Format berkas tidak valid atau rusak.' };
    }

    // Dukungan otomatis untuk berkas cadangan SIMNI PWA versi lama (format: "simni-pwa-backup")
    if (obj.format === 'simni-pwa-backup' && obj.database && typeof obj.database === 'object') {
      const converted = convertLegacyPwaBackupToClassBackup(obj as Record<string, unknown>, expectedClassId);
      return { valid: true, payload: converted };
    }

    if (obj.signature !== 'SIMNI_CLASS_BACKUP_V1') {
      return { 
        valid: false, 
        error: 'Berkas ini bukan berkas cadangan lokal resmi SIMNI PRO (Tanda tangan digital tidak sesuai).' 
      };
    }

    if (!obj.classId || !obj.data) {
      return { valid: false, error: 'Struktur data cadangan tidak lengkap.' };
    }

    // Jika berkas hasil konversi Kelas Uji / allowAnyClass, sesuaikan otomatis ke kelas yang sedang dibuka
    if (obj.allowAnyClass === true || obj.classId === 'Kelas Uji') {
      const adapted = adaptClassBackupToTargetClass(obj as ClassBackupPayload, expectedClassId);
      return { valid: true, payload: adapted };
    }

    if (obj.classId !== expectedClassId) {
      return {
        valid: false,
        error: `Peringatan Keamanan Rombel: Berkas cadangan ini untuk Kelas ${obj.classId}, namun Anda sedang mengelola Kelas ${expectedClassId}. Pemulihan ditolak untuk mencegah data tertukar.`
      };
    }

    return { valid: true, payload: obj as ClassBackupPayload };
  } catch (err) {
    return { valid: false, error: 'Gagal memproses berkas JSON: ' + (err instanceof Error ? err.message : 'Kesalahan sintaks') };
  }
}

export async function restoreClassBackupToSystem(
  payload: ClassBackupPayload,
  mode: 'overwrite' | 'merge'
): Promise<boolean> {
  const store = useAppStore.getState();

  let nextStudents = mode === 'overwrite' ? {} : { ...store.students };
  // Masukkan siswa dari backup
  if (payload.data.students) {
    if (mode === 'overwrite') {
      // Hapus hanya siswa kelas ini
      const kept = Object.fromEntries(Object.entries(store.students).filter(([, s]) => s.Kelas !== payload.classId));
      nextStudents = { ...kept, ...payload.data.students };
    } else {
      nextStudents = { ...nextStudents, ...payload.data.students };
    }
  }

  const nextPresensi = mode === 'overwrite' 
    ? payload.data.presensi || {} 
    : { ...store.presensi, ...(payload.data.presensi || {}) };

  const nextMapelTP = mode === 'overwrite'
    ? payload.data.mapelTP || {}
    : { ...store.mapelTP, ...(payload.data.mapelTP || {}) };

  const nextNilaiTP = mode === 'overwrite'
    ? payload.data.nilaiTP || {}
    : { ...store.nilaiTP, ...(payload.data.nilaiTP || {}) };

  const nextJurnal = mode === 'overwrite'
    ? payload.data.jurnal || {}
    : { ...store.jurnal, ...(payload.data.jurnal || {}) };

  const nextJadwal = mode === 'overwrite'
    ? payload.data.jadwal || store.jadwal || {}
    : { ...(store.jadwal || {}), ...(payload.data.jadwal || {}) };

  const nextCatatan = mode === 'overwrite'
    ? payload.data.catatan || {}
    : { ...store.catatan, ...(payload.data.catatan || {}) };

  const nextDokumen = mode === 'overwrite'
    ? payload.data.dokumen || store.dokumen || {}
    : { ...(store.dokumen || {}), ...(payload.data.dokumen || {}) };

  // Simpan ke Zustand Store
  store.setCollection('students', nextStudents);
  store.setCollection('presensi', nextPresensi);
  store.setCollection('mapelTP', nextMapelTP);
  store.setCollection('nilaiTP', nextNilaiTP);
  store.setCollection('jurnal', nextJurnal);
  if (payload.data.jadwal) {
    store.setCollection('jadwal', nextJadwal);
  }
  store.setCollection('catatan', nextCatatan);
  if (payload.data.dokumen) {
    store.setCollection('dokumen', nextDokumen);
  }

  if (payload.data.pengaturan) {
    store.setCollection('pengaturan', payload.data.pengaturan);
    const trimmedTeacher = payload.data.pengaturan.wali_kelas?.trim();
    if (trimmedTeacher && store.currentUser) {
      store.setCurrentUser({ ...store.currentUser, name: trimmedTeacher });
    }
  }

  // Simpan ke localStorage sandbox, IndexedDB cache, dan sinkronkan ke Firebase RTDB via API
  if (typeof window !== 'undefined') {
    const year = payload.academicYear || store.academicYear;
    const classId = payload.classId;
    try {
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Siswa`, JSON.stringify(payload.data.students));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Presensi`, JSON.stringify(payload.data.presensi));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/NilaiTP`, JSON.stringify(payload.data.nilaiTP));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Jurnal`, JSON.stringify(payload.data.jurnal));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Catatan`, JSON.stringify(payload.data.catatan));
    } catch (e) {
      console.warn('Failed to sync to mock localStorage:', e);
    }

    // Simpan ke IndexedDB cache lokal
    void saveOfflineSnapshot(`${year}_${classId}_Siswa`, nextStudents);
    void saveOfflineSnapshot(`${year}_${classId}_Presensi`, nextPresensi);
    void saveOfflineSnapshot(`${year}_${classId}_Mapel_TP`, nextMapelTP);
    void saveOfflineSnapshot(`${year}_${classId}_Nilai_TP`, nextNilaiTP);
    void saveOfflineSnapshot(`${year}_${classId}_Jurnal`, nextJurnal);
    if (payload.data.jadwal) {
      void saveOfflineSnapshot(`${year}_${classId}_Jadwal`, nextJadwal);
    }
    void saveOfflineSnapshot(`${year}_${classId}_Catatan`, nextCatatan);
    if (payload.data.dokumen) {
      void saveOfflineSnapshot(`${year}_${classId}_Dokumen`, nextDokumen);
    }
    if (payload.data.pengaturan) {
      void saveOfflineSnapshot(`${year}_${classId}_Pengaturan/Identitas`, payload.data.pengaturan);
    }

    // Persistensi ke Firebase Realtime Database melalui server endpoint
    if (process.env.NODE_ENV !== 'test') {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-mutation-id': `restore_${classId}_${Date.now()}`
        },
        body: JSON.stringify({
          action: 'restore_class_backup',
          classId,
          academicYear: year,
          mode,
          payload
        })
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(
          errBody.error || errBody.message || `Gagal menyinkronkan pemulihan kelas ke server (HTTP ${res.status}).`
        );
      }
    }
  }
  return true;
}

// ---------------------------------------------------------------------
// 4. Fungsi Helper Pencadangan Master Database (Khusus Superuser)
// ---------------------------------------------------------------------
export function exportMasterDatabaseJson(
  currentUser: UserSession,
  state: AppState
): void {
  // Kumpulkan seluruh data localStorage yang berhubungan dengan SIMNI
  const allWorkspaces: Record<string, unknown> = {};
  if (typeof window !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('SIMNI_MOCK_')) {
        try {
          const val = localStorage.getItem(key);
          allWorkspaces[key] = val ? JSON.parse(val) : null;
        } catch {}
      }
    }
  }

  const payload: MasterBackupPayload = {
    signature: 'SIMNI_MASTER_FULL_BACKUP_V1',
    exportedAt: new Date().toISOString(),
    exportedBy: currentUser.name + ` (${currentUser.role})`,
    institution: state.pengaturan.nama_sekolah,
    activeAcademicYear: state.academicYear,
    data: {
      accounts: state.accounts,
      proposals: state.proposals,
      alumni: state.alumni,
      mutations: state.mutations,
      pengaturan: state.pengaturan,
      workspaces: allWorkspaces
    },
    summary: {
      totalAccounts: state.accounts.length,
      totalProposals: state.proposals.length,
      totalAlumni: state.alumni.length,
      totalMutations: state.mutations.length,
      totalWorkspacesRecorded: Object.keys(allWorkspaces).length
    }
  };

  const filename = `SIMNI_MASTER_DATABASE_${state.pengaturan.nama_sekolah.replace(/\s+/g, '_')}_${Date.now()}.json`;
  downloadJsonFile(payload, filename);
}

export function parseAndValidateMasterBackup(
  jsonText: string
): { valid: boolean; payload?: MasterBackupPayload; error?: string } {
  try {
    const obj = JSON.parse(jsonText);
    if (!obj || typeof obj !== 'object') {
      return { valid: false, error: 'Format berkas tidak valid.' };
    }

    if (obj.signature !== 'SIMNI_MASTER_FULL_BACKUP_V1') {
      return {
        valid: false,
        error: 'Berkas ini bukan Master Database SIMNI PRO yang sah (Tanda tangan digital tidak sesuai).'
      };
    }

    if (!obj.data || !Array.isArray(obj.data.accounts)) {
      return { valid: false, error: 'Struktur Master Database tidak lengkap.' };
    }

    return { valid: true, payload: obj as MasterBackupPayload };
  } catch (err) {
    return { valid: false, error: 'Gagal memproses JSON: ' + (err instanceof Error ? err.message : 'Kesalahan sintaks') };
  }
}

export function restoreMasterDatabaseToSystem(payload: MasterBackupPayload): void {
  const store = useAppStore.getState();

  // 1. Pulihkan Akun Pengguna
  if (Array.isArray(payload.data.accounts)) {
    saveStoredAccounts(payload.data.accounts);
    store.setAccounts(payload.data.accounts);
  }

  // 2. Pulihkan Usulan Formasi Rombel
  if (Array.isArray(payload.data.proposals)) {
    saveStoredProposals(payload.data.proposals);
    useAppStore.setState({ proposals: payload.data.proposals });
  }

  // 3. Pulihkan Buku Induk Alumni
  if (Array.isArray(payload.data.alumni)) {
    saveStoredAlumni(payload.data.alumni);
    useAppStore.setState({ alumni: payload.data.alumni });
  }

  // 4. Pulihkan Buku Induk Mutasi
  if (Array.isArray(payload.data.mutations)) {
    saveStoredMutations(payload.data.mutations);
    useAppStore.setState({ mutations: payload.data.mutations });
  }

  // 5. Pulihkan Pengaturan Sekolah
  if (payload.data.pengaturan) {
    store.setCollection('pengaturan', payload.data.pengaturan);
  }

  // 6. Pulihkan Seluruh Snapshot Workspaces ke localStorage (Sanitasi kunci ketat)
  if (typeof window !== 'undefined' && payload.data.workspaces && typeof payload.data.workspaces === 'object') {
    Object.entries(payload.data.workspaces).forEach(([key, val]) => {
      if (
        typeof key === 'string' &&
        key.startsWith('SIMNI_MOCK_') &&
        !['__proto__', 'constructor', 'prototype'].includes(key) &&
        /^[a-zA-Z0-9_\-\/:]+$/.test(key)
      ) {
        try {
          localStorage.setItem(key, JSON.stringify(val));
        } catch {}
      }
    });
  }

  // 7. Set Tahun Ajaran Aktif jika ada
  if (payload.activeAcademicYear) {
    store.setAcademicYear(payload.activeAcademicYear);
  }

  // 8. Sinkronkan pemulihan Master Database ke server ketika online
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
    void fetch('/api/admin/backup', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-mutation-id': `restore_master_${Date.now()}`
      },
      body: JSON.stringify(payload)
    }).catch((err) => {
      console.warn('[MasterBackup] Gagal menyinkronkan pemulihan Master Database ke server:', err);
    });
  }
}

// Helper Download JSON di browser
function downloadJsonFile(data: unknown, filename: string): void {
  const jsonStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(data, null, 2));
  const a = document.createElement('a');
  a.setAttribute('href', jsonStr);
  a.setAttribute('download', filename);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
