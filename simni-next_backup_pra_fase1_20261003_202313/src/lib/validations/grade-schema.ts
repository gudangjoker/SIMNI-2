import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const LearningObjectiveSchema = z.object({
  ID_mapel: z.string().min(1, 'ID Mapel wajib diisi'),
  kode_tp: z.string().min(1, 'Kode TP wajib diisi'),
  mapel: z.string().min(1, 'Mata pelajaran wajib diisi'),
  bab: z.string().max(100).optional(),
  semester: z.enum(['1', '2']),
  deskripsi: z.string().min(1, 'Deskripsi TP wajib diisi').max(2000, 'Deskripsi maksimal 2000 karakter')
});

export const GradeSchema = z.object({
  NISN: z.string().regex(/^\d{10}$/, 'NISN harus 10 digit'),
  learningObjectiveId: z.string().min(1, 'ID Tujuan Pembelajaran wajib diisi'),
  nilai: z.number().min(0, 'Nilai minimal 0').max(100, 'Nilai maksimal 100'),
  mapel: z.string().min(1, 'Mata pelajaran wajib diisi'),
  Kelas: ClassIdSchema,
  'Nama Lengkap': z.string().min(1, 'Nama lengkap siswa wajib diisi')
});

export const BatchGradeUpdateSchema = z.object({
  grades: z.array(GradeSchema),
  classId: ClassIdSchema,
  academicYear: z.string().regex(/^\d{4}-\d{4}$/)
});

export type LearningObjectiveInput = z.infer<typeof LearningObjectiveSchema>;
export type GradeInput = z.infer<typeof GradeSchema>;
export type BatchGradeUpdateInput = z.infer<typeof BatchGradeUpdateSchema>;
