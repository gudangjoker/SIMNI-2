import { ClassId } from './auth';

export type StudentStatus = 'aktif' | 'mutasi_keluar' | 'lulus';

export interface Student {
  ID_Siswa: string;
  NISN: string;           // Tepat 10 digit angka
  'Nama Lengkap': string; // 1 - 160 karakter
  Panggilan?: string;
  Kelas: ClassId;
  Kelompok?: string;      // Rombel BTQ
  foto?: string;          // URL Cloudinary HTTPS
  foto_public_id?: string;
  status?: StudentStatus;
  alasanMutasi?: string;
  sekolahTujuan?: string;
  tanggalMutasi?: string;
  tahunLulus?: string;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface StudentPromotionItem {
  nisn: string;
  namaLengkap: string;
  currentClass: ClassId;
  targetClass: ClassId;
  keterangan?: string;
}

export interface StudentPromotionProposal {
  id: string;                 // PROP_{timestamp}_{fromClass}
  fromClass: ClassId;
  proposalType?: 'promotion' | 'graduation';
  submittedBy: string;        // Nama guru pengusul
  submittedByUid: string;
  sourceAcademicYear: string; // misal 2026-2027
  targetAcademicYear: string; // misal 2027-2028
  status: 'pending' | 'processing' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  notes?: string;
  students: StudentPromotionItem[];
}

export interface StudentMutationRecord {
  id: string;
  nisn: string;
  namaLengkap: string;
  kelasAsal: ClassId;
  tahunAjaran: string;
  alasan: string;
  sekolahTujuan?: string;
  tanggalMutasi: string;
  dicatatOleh: string;
  tipe: 'mutasi_keluar' | 'hapus_permanen';
}

export interface AlumniRecord {
  id: string;
  nisn: string;
  namaLengkap: string;
  kelasTerakhir: ClassId;
  tahunLulus: string; // e.g. 2026-2027
  tanggalLulus: string;
  diprosesOleh: string;
  keterangan?: string;
}

export type EnrollmentStatus = 'aktif' | 'naik_kelas' | 'tinggal_kelas' | 'lulus' | 'mutasi_keluar';

export interface StudentEnrollmentHistory {
  enrollmentId: string; // ENR_{nisn}_{academicYear}
  studentNisn: string;
  studentName: string;
  academicYear: string; // e.g. "2024/2025" or "2024-2025"
  classId: ClassId;
  status: EnrollmentStatus;
  enrolledAt: string; // ISO 8601 Date
  completedAt?: string;
  finalRank?: number;
  averageScore?: number;
  notes?: string;
  version: number;
}

