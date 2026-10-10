import { ClassId, UserSession } from '@/types/auth';
import { SchoolSettings } from '@/types/settings';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';
import { AttendanceRecord } from '@/types/attendance';
import { Grade, LearningObjective } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Note } from '@/types/note';
import { AppState, useAppStore } from '@/stores/app-store';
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
  };
  summary: {
    totalSiswa: number;
    totalPresensi: number;
    totalNilai: number;
    totalJurnal: number;
    totalCatatan: number;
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
      jadwal: state.jadwal
    },
    summary: {
      totalSiswa: Object.keys(classStudents).length,
      totalPresensi: Object.keys(state.presensi).length,
      totalNilai: Object.keys(state.nilaiTP).length,
      totalJurnal: Object.keys(state.jurnal).length,
      totalCatatan: Object.keys(state.catatan).length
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

    if (obj.signature !== 'SIMNI_CLASS_BACKUP_V1') {
      return { 
        valid: false, 
        error: 'Berkas ini bukan berkas cadangan lokal resmi SIMNI PRO (Tanda tangan digital tidak sesuai).' 
      };
    }

    if (!obj.classId || !obj.data) {
      return { valid: false, error: 'Struktur data cadangan tidak lengkap.' };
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

export function restoreClassBackupToSystem(
  payload: ClassBackupPayload,
  mode: 'overwrite' | 'merge'
): void {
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

  const nextCatatan = mode === 'overwrite'
    ? payload.data.catatan || {}
    : { ...store.catatan, ...(payload.data.catatan || {}) };

  // Simpan ke Zustand Store
  store.setCollection('students', nextStudents);
  store.setCollection('presensi', nextPresensi);
  store.setCollection('mapelTP', nextMapelTP);
  store.setCollection('nilaiTP', nextNilaiTP);
  store.setCollection('jurnal', nextJurnal);
  store.setCollection('catatan', nextCatatan);

  if (payload.data.pengaturan) {
    store.setCollection('pengaturan', payload.data.pengaturan);
  }

  // Simpan ke localStorage sandbox jika mock mode
  if (typeof window !== 'undefined') {
    try {
      const year = payload.academicYear || store.academicYear;
      const classId = payload.classId;
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Siswa`, JSON.stringify(payload.data.students));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Presensi`, JSON.stringify(payload.data.presensi));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/NilaiTP`, JSON.stringify(payload.data.nilaiTP));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Jurnal`, JSON.stringify(payload.data.jurnal));
      localStorage.setItem(`SIMNI_MOCK_workspaces/ws_kelas${classId.toLowerCase()}/academicYears/${year}/Catatan`, JSON.stringify(payload.data.catatan));
    } catch (e) {
      console.warn('Failed to sync to mock localStorage:', e);
    }
  }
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
        } catch (e) {}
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
        } catch (e) {}
      }
    });
  }

  // 7. Set Tahun Ajaran Aktif jika ada
  if (payload.activeAcademicYear) {
    store.setAcademicYear(payload.activeAcademicYear);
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
