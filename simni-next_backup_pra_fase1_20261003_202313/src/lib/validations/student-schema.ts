import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const StudentStatusSchema = z.enum(['aktif', 'mutasi_keluar', 'lulus']);

export const StudentSchema = z.object({
  ID_Siswa: z.string().min(1, 'ID Siswa wajib diisi'),
  NISN: z.string().regex(/^\d{10}$/, 'NISN wajib terdiri tepat dari 10 digit angka numerik'),
  'Nama Lengkap': z.string().min(1, 'Nama lengkap wajib diisi').max(160, 'Nama lengkap maksimal 160 karakter'),
  Panggilan: z.string().max(50).optional(),
  Kelas: ClassIdSchema,
  Kelompok: z.string().max(100).optional(),
  foto: z.string().url('URL foto tidak valid').optional().or(z.literal('')),
  foto_public_id: z.string().optional(),
  status: StudentStatusSchema.optional(),
  alasanMutasi: z.string().optional(),
  sekolahTujuan: z.string().optional(),
  tanggalMutasi: z.string().optional(),
  tahunLulus: z.string().optional()
});

export const StudentPromotionItemSchema = z.object({
  nisn: z.string().regex(/^\d{10}$/, 'NISN tidak valid'),
  namaLengkap: z.string().min(1),
  currentClass: ClassIdSchema,
  targetClass: ClassIdSchema,
  keterangan: z.string().optional()
});

export const StudentPromotionProposalSchema = z.object({
  id: z.string().min(1),
  fromClass: ClassIdSchema,
  proposalType: z.enum(['promotion', 'graduation']).optional(),
  submittedBy: z.string().min(1),
  submittedByUid: z.string().min(1),
  sourceAcademicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY'),
  targetAcademicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY'),
  status: z.enum(['pending', 'approved', 'rejected']),
  submittedAt: z.string(),
  reviewedAt: z.string().optional(),
  reviewedBy: z.string().optional(),
  notes: z.string().optional(),
  students: z.array(StudentPromotionItemSchema)
});

export const StudentMutationRecordSchema = z.object({
  id: z.string().min(1),
  nisn: z.string().regex(/^\d{10}$/),
  namaLengkap: z.string().min(1),
  kelasAsal: ClassIdSchema,
  tahunAjaran: z.string().regex(/^\d{4}-\d{4}$/),
  alasan: z.string().min(1),
  sekolahTujuan: z.string().optional(),
  tanggalMutasi: z.string(),
  dicatatOleh: z.string().min(1),
  tipe: z.enum(['mutasi_keluar', 'hapus_permanen'])
});

export const AlumniRecordSchema = z.object({
  id: z.string().min(1),
  nisn: z.string().regex(/^\d{10}$/),
  namaLengkap: z.string().min(1),
  kelasTerakhir: ClassIdSchema,
  tahunLulus: z.string().regex(/^\d{4}-\d{4}$/),
  tanggalLulus: z.string(),
  diprosesOleh: z.string().min(1),
  keterangan: z.string().optional()
});

export type StudentInput = z.infer<typeof StudentSchema>;
export type StudentPromotionProposalInput = z.infer<typeof StudentPromotionProposalSchema>;
