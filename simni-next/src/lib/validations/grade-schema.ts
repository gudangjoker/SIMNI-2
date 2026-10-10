import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const LearningObjectiveSchema = z.object({
  ID_mapel: z.string().min(1, 'ID Mapel wajib diisi').max(100, 'ID Mapel maksimal 100 karakter'),
  kode_tp: z.string().min(1, 'Kode TP wajib diisi').max(50, 'Kode TP maksimal 50 karakter'),
  mapel: z.string().min(1, 'Mata pelajaran wajib diisi').max(100, 'Mata pelajaran maksimal 100 karakter'),
  bab: z.string().max(100).optional(),
  semester: z.enum(['1', '2']),
  deskripsi: z.string().min(1, 'Deskripsi TP wajib diisi').max(2000, 'Deskripsi maksimal 2000 karakter')
});

export const GradeSchema = z.object({
  NISN: z.string().regex(/^\d{10}$/, 'NISN harus 10 digit'),
  learningObjectiveId: z.string().min(1, 'ID Tujuan Pembelajaran wajib diisi').max(100),
  nilai: z.number().min(0, 'Nilai minimal 0').max(100, 'Nilai maksimal 100'),
  mapel: z.string().min(1, 'Mata pelajaran wajib diisi').max(100, 'Mata pelajaran maksimal 100 karakter'),
  Kelas: ClassIdSchema,
  'Nama Lengkap': z.string().min(1, 'Nama lengkap siswa wajib diisi').max(200, 'Nama lengkap maksimal 200 karakter')
});

export const BatchGradeUpdateSchema = z.object({
  grades: z.array(GradeSchema).max(500, 'Batch nilai maksimal 500 item'),
  classId: ClassIdSchema,
  academicYear: z.string().regex(/^\d{4}-\d{4}$/)
});

export type LearningObjectiveInput = z.infer<typeof LearningObjectiveSchema>;
export type GradeInput = z.infer<typeof GradeSchema>;
export type BatchGradeUpdateInput = z.infer<typeof BatchGradeUpdateSchema>;
