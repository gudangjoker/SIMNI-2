import { ClassId, UserSession } from '@/types/auth';
import { SchoolSettings } from '@/types/settings';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';
import { AttendanceRecord } from '@/types/attendance';
import { Grade, LearningObjective } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Note } from '@/types/note';
import { AppState } from '@/stores/app-store';
import { calculateSha256, verifyChecksum } from './checksum';

export interface BackupV2Header {
  signature: 'SIMNI_ENTERPRISE_BACKUP_V2';
  schemaVersion: 2;
  databaseVersion: string;
  exportedAt: string;
  exportedBy: string;
  exportedByUid?: string;
  backupType: 'class' | 'master';
  classId?: ClassId;
  academicYear: string;
  checksumSha256: string;
}

export interface ClassBackupPayloadV2 {
  header: BackupV2Header;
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

export interface MasterBackupPayloadV2 {
  header: BackupV2Header;
  data: {
    accounts: UserSession[];
    proposals: StudentPromotionProposal[];
    alumni: AlumniRecord[];
    mutations: StudentMutationRecord[];
    pengaturan: SchoolSettings;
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

export async function createClassBackupV2(
  classId: ClassId,
  academicYear: string,
  currentUser: UserSession,
  state: AppState
): Promise<ClassBackupPayloadV2> {
  const classStudents: Record<string, Student> = {};
  Object.values(state.students).forEach((s) => {
    if (s.Kelas === classId) {
      classStudents[s.NISN] = s;
    }
  });

  const rawData = {
    pengaturan: state.pengaturan,
    students: classStudents,
    presensi: state.presensi,
    mapelTP: state.mapelTP,
    nilaiTP: state.nilaiTP,
    jurnal: state.jurnal,
    catatan: state.catatan,
    jadwal: state.jadwal
  };

  const dataJson = JSON.stringify(rawData);
  const checksum = await calculateSha256(dataJson);

  return {
    header: {
      signature: 'SIMNI_ENTERPRISE_BACKUP_V2',
      schemaVersion: 2,
      databaseVersion: '2.0.0',
      exportedAt: new Date().toISOString(),
      exportedBy: currentUser.name,
      exportedByUid: currentUser.uid,
      backupType: 'class',
      classId,
      academicYear,
      checksumSha256: checksum
    },
    data: rawData,
    summary: {
      totalSiswa: Object.keys(classStudents).length,
      totalPresensi: Object.keys(state.presensi).length,
      totalNilai: Object.keys(state.nilaiTP).length,
      totalJurnal: Object.keys(state.jurnal).length,
      totalCatatan: Object.keys(state.catatan).length
    }
  };
}

export interface BackupValidationResult<T> {
  valid: boolean;
  version: 1 | 2;
  payload?: T;
  error?: string;
  isChecksumVerified?: boolean;
}

export async function validateClassBackupPayload(
  jsonText: string,
  expectedClassId: ClassId
): Promise<BackupValidationResult<ClassBackupPayloadV2>> {
  try {
    const obj = JSON.parse(jsonText);
    if (!obj || typeof obj !== 'object') {
      return { valid: false, version: 2, error: 'Berkas cadangan tidak valid atau rusak.' };
    }

    // Version 2 format
    if (obj.header && obj.header.signature === 'SIMNI_ENTERPRISE_BACKUP_V2') {
      const header = obj.header as BackupV2Header;
      if (header.classId !== expectedClassId) {
        return {
          valid: false,
          version: 2,
          error: `Peringatan Keamanan Rombel: Berkas cadangan untuk Kelas ${header.classId}, namun Anda sedang mengelola Kelas ${expectedClassId}.`
        };
      }

      // Checksum verification
      const rawDataString = JSON.stringify(obj.data);
      const isChecksumValid = await verifyChecksum(rawDataString, header.checksumSha256);
      if (!isChecksumValid) {
        return {
          valid: false,
          version: 2,
          error: 'Integritas data gagal diverifikasi (Checksum SHA-256 tidak sesuai). Berkas mungkin telah dimodifikasi atau rusak.'
        };
      }

      return {
        valid: true,
        version: 2,
        payload: obj as ClassBackupPayloadV2,
        isChecksumVerified: true
      };
    }

    // Legacy Version 1 fallback (backward compatibility)
    if (obj.signature === 'SIMNI_CLASS_BACKUP_V1') {
      if (obj.classId !== expectedClassId) {
        return {
          valid: false,
          version: 1,
          error: `Peringatan Keamanan Rombel: Berkas cadangan V1 untuk Kelas ${obj.classId}, namun Anda sedang mengelola Kelas ${expectedClassId}.`
        };
      }

      // Synthesize V2 payload
      const synthesizedV2: ClassBackupPayloadV2 = {
        header: {
          signature: 'SIMNI_ENTERPRISE_BACKUP_V2',
          schemaVersion: 2,
          databaseVersion: '1.0.0-migrated',
          exportedAt: obj.exportedAt || new Date().toISOString(),
          exportedBy: obj.exportedBy || 'Legacy User',
          backupType: 'class',
          classId: obj.classId,
          academicYear: obj.academicYear || '2024/2025',
          checksumSha256: 'legacy_v1_no_checksum'
        },
        data: obj.data || {},
        summary: obj.summary || {
          totalSiswa: 0,
          totalPresensi: 0,
          totalNilai: 0,
          totalJurnal: 0,
          totalCatatan: 0
        }
      };

      return {
        valid: true,
        version: 1,
        payload: synthesizedV2,
        isChecksumVerified: false
      };
    }

    return { valid: false, version: 2, error: 'Format berkas bukan cadangan resmi SIMNI.' };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Kesalahan parsing JSON.';
    return { valid: false, version: 2, error: `Gagal membaca berkas: ${msg}` };
  }
}
