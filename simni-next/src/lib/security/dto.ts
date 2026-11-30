import 'server-only';
import { UserSession, UserRole, ClassId, SpecialistSubject, SpecialistGradeLevel } from '@/types/auth';
import { StudentStatus } from '@/types/student';
import { SchoolSettings } from '@/types/settings';

/**
 * Strict DTO Types for Server-to-Client Boundary (Zero-Trust Security: Dimension 1)
 * Strips internal database columns, server-side secrets, credentials, and debug keys.
 */

export interface SafeUserDTO {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  assignedClass: ClassId;
  subject?: SpecialistSubject;
  assignedGradeLevel?: SpecialistGradeLevel;
}

/**
 * DTO khusus daftar akun (bukan sesi): menambahkan status dan registrationId
 * agar UI dapat menampilkan akun yang menunggu persetujuan.
 */
export interface SafeUserListDTO extends SafeUserDTO {
  status?: UserSession['status'];
  registrationId?: string;
}

export interface SafeStudentDTO {
  ID_Siswa: string;
  NISN: string;
  'Nama Lengkap': string;
  Panggilan?: string;
  Kelas: ClassId;
  Kelompok?: string;
  foto?: string;
  foto_public_id?: string;
  status?: StudentStatus;
  alasanMutasi?: string;
  sekolahTujuan?: string;
  tanggalMutasi?: string;
  tahunLulus?: string;
}

export type SafeSchoolSettingsDTO = SchoolSettings;

const FORBIDDEN_SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'hash',
  'salt',
  'token',
  'sessiontoken',
  'secret',
  'otp',
  'privatekey',
  'serviceaccount',
  'credential',
  'adminkey'
]);

/**
 * Strips any forbidden or sensitive keys from an arbitrary object recursively.
 */
export function deepSanitizeRecord<T>(data: T): T {
  if (data === null || data === undefined) return data;
  if (typeof data !== 'object') return data;

  if (Array.isArray(data)) {
    return data.map((item) => deepSanitizeRecord(item)) as unknown as T;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (FORBIDDEN_SENSITIVE_KEYS.has(key.toLowerCase())) {
      continue; // Block sensitive credential/token
    }
    sanitized[key] = typeof value === 'object' && value !== null ? deepSanitizeRecord(value) : value;
  }
  return sanitized as T;
}

/**
 * Strict DTO Mapper for User Sessions & Accounts.
 * Guarantees zero sensitive data leakage to client components.
 */
export function toSafeUserDTO(raw: unknown): SafeUserDTO {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Data pengguna tidak valid untuk DTO mapping.');
  }
  const u = raw as Partial<UserSession>;
  return {
    uid: String(u.uid || ''),
    name: String(u.name || ''),
    email: String(u.email || ''),
    role: (u.role || 'guru_kelas') as UserRole,
    assignedClass: (u.assignedClass || '3A') as ClassId,
    ...(u.subject ? { subject: u.subject as SpecialistSubject } : {}),
    ...(u.assignedGradeLevel ? { assignedGradeLevel: u.assignedGradeLevel as SpecialistGradeLevel } : {})
  };
}

export function toSafeUserListDTO(rawList: unknown): SafeUserListDTO[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((raw) => {
    const base = toSafeUserDTO(raw);
    const u = raw as Partial<UserSession> & { registrationId?: unknown };
    return {
      ...base,
      ...(u.status ? { status: u.status } : {}),
      ...(u.registrationId ? { registrationId: String(u.registrationId) } : {})
    };
  });
}

/**
 * Strict DTO Mapper for Student records.
 */
export function toSafeStudentDTO(raw: unknown): SafeStudentDTO {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Data siswa tidak valid untuk DTO mapping.');
  }
  const s = raw as Record<string, unknown>;
  const clean: SafeStudentDTO = {
    ID_Siswa: String(s.ID_Siswa || s.id || ''),
    NISN: String(s.NISN || ''),
    'Nama Lengkap': String(s['Nama Lengkap'] || s.nama || ''),
    Kelas: (s.Kelas || '3A') as ClassId
  };

  if (s.Panggilan) clean.Panggilan = String(s.Panggilan);
  if (s.Kelompok) clean.Kelompok = String(s.Kelompok);
  if (s.foto) clean.foto = String(s.foto);
  if (s.foto_public_id) clean.foto_public_id = String(s.foto_public_id);
  if (s.status) clean.status = s.status as StudentStatus;
  if (s.alasanMutasi) clean.alasanMutasi = String(s.alasanMutasi);
  if (s.sekolahTujuan) clean.sekolahTujuan = String(s.sekolahTujuan);
  if (s.tanggalMutasi) clean.tanggalMutasi = String(s.tanggalMutasi);
  if (s.tahunLulus) clean.tahunLulus = String(s.tahunLulus);

  return clean;
}

export function toSafeStudentMapDTO(
  rawMap: Record<string, unknown> | null | undefined
): Record<string, SafeStudentDTO> {
  if (!rawMap || typeof rawMap !== 'object') return {};
  const result: Record<string, SafeStudentDTO> = {};
  for (const [key, val] of Object.entries(rawMap)) {
    result[key] = toSafeStudentDTO(val);
  }
  return result;
}

/**
 * Strict DTO Mapper for School Settings.
 */
export function toSafeSchoolSettingsDTO(raw: unknown): SafeSchoolSettingsDTO {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Data pengaturan sekolah tidak valid untuk DTO mapping.');
  }
  const s = raw as Partial<SchoolSettings>;
  return {
    nama_aplikasi: String(s.nama_aplikasi || 'SIMNI Administrasi Kelas'),
    tahun_pelajaran: String(s.tahun_pelajaran || '2026-2027'),
    nama_yayasan: String(s.nama_yayasan || ''),
    nama_sekolah: String(s.nama_sekolah || ''),
    status_akreditasi: String(s.status_akreditasi || 'A'),
    kota: String(s.kota || ''),
    nomor_izin: String(s.nomor_izin || ''),
    ...(s.kepala_sekolah ? { kepala_sekolah: String(s.kepala_sekolah) } : {}),
    ...(s.nuks_kepala_sekolah ? { nuks_kepala_sekolah: String(s.nuks_kepala_sekolah) } : {}),
    ...(s.wali_kelas ? { wali_kelas: String(s.wali_kelas) } : {}),
    ...(s.nuptk_wali_kelas ? { nuptk_wali_kelas: String(s.nuptk_wali_kelas) } : {})
  };
}
