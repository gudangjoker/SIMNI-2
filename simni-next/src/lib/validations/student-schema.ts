import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const StudentStatusSchema = z.enum(['aktif', 'mutasi_keluar', 'lulus']);

export const StudentSchema = z.object({
  ID_Siswa: z.string().min(1, 'ID Siswa wajib diisi').max(64, 'ID Siswa maksimal 64 karakter'),
  NISN: z.string().regex(/^\d{10}$/, 'NISN wajib terdiri tepat dari 10 digit angka numerik'),
  'Nama Lengkap': z.string().min(1, 'Nama lengkap wajib diisi').max(160, 'Nama lengkap maksimal 160 karakter'),
  Panggilan: z.string().max(50).optional(),
  Kelas: ClassIdSchema,
  Kelompok: z.string().max(100).optional(),
  foto: z
    .string()
    .max(500, 'URL foto maksimal 500 karakter')
    .url('URL foto tidak valid')
    .regex(/^https:\/\//, 'URL foto wajib menggunakan HTTPS')
    .optional()
    .or(z.literal('')),
  foto_public_id: z.string().max(255).optional(),
  status: StudentStatusSchema.optional(),
  alasanMutasi: z.string().max(500).optional(),
  sekolahTujuan: z.string().max(200).optional(),
  tanggalMutasi: z.string().max(50).optional(),
  tahunLulus: z.string().max(50).optional()
});

export const StudentPromotionItemSchema = z.object({
  nisn: z.string().regex(/^\d{10}$/, 'NISN tidak valid'),
  namaLengkap: z.string().min(1).max(200),
  currentClass: ClassIdSchema,
  targetClass: ClassIdSchema,
  keterangan: z.string().max(500).optional()
});

const SAFE_RECORD_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

export const StudentPromotionProposalSchema = z.object({
  id: z.string().regex(SAFE_RECORD_ID_REGEX, 'Format ID proposal tidak valid'),
  fromClass: ClassIdSchema,
  proposalType: z.enum(['promotion', 'graduation']).optional(),
  submittedBy: z.string().min(1).max(200),
  submittedByUid: z.string().min(1).max(64),
  sourceAcademicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY'),
  targetAcademicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY'),
  status: z.enum(['pending', 'processing', 'approved', 'rejected']),
  submittedAt: z.string().max(50),
  reviewedAt: z.string().max(50).optional(),
  reviewedBy: z.string().max(200).optional(),
  notes: z.string().max(1000).optional(),
  students: z.array(StudentPromotionItemSchema).max(100, 'Proposal maksimal 100 siswa')
});

export const StudentMutationRecordSchema = z.object({
  id: z.string().regex(SAFE_RECORD_ID_REGEX, 'Format ID mutasi tidak valid'),
  nisn: z.string().regex(/^\d{10}$/),
  namaLengkap: z.string().min(1).max(200),
  kelasAsal: ClassIdSchema,
  tahunAjaran: z.string().regex(/^\d{4}-\d{4}$/),
  alasan: z.string().min(1).max(500),
  sekolahTujuan: z.string().max(200).optional(),
  tanggalMutasi: z.string().max(50),
  dicatatOleh: z.string().min(1).max(200),
  tipe: z.enum(['mutasi_keluar', 'hapus_permanen'])
});

export const AlumniRecordSchema = z.object({
  id: z.string().regex(SAFE_RECORD_ID_REGEX, 'Format ID alumni tidak valid'),
  nisn: z.string().regex(/^\d{10}$/),
  namaLengkap: z.string().min(1).max(200),
  kelasTerakhir: ClassIdSchema,
  tahunLulus: z.string().regex(/^\d{4}-\d{4}$/),
  tanggalLulus: z.string().max(50),
  diprosesOleh: z.string().min(1).max(200),
  keterangan: z.string().max(500).optional()
});

export type StudentInput = z.infer<typeof StudentSchema>;
export type StudentPromotionProposalInput = z.infer<typeof StudentPromotionProposalSchema>;
