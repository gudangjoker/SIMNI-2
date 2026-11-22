import { z } from 'zod';

export const ClassIdSchema = z.enum([
  '1A', '1B', '2A', '2B', '3A', '3B',
  '4A', '4B', '5A', '5B', '6A', '6B',
  'PJOK', 'PAI'
]);

export const UserRoleSchema = z.enum(['superuser', 'kepala_sekolah', 'operator', 'guru_kelas', 'guru_mapel']);

export const SpecialistGradeLevelSchema = z.enum(['1-3', '4-6', 'all']);

export const SpecialistSubjectSchema = z.enum([
  'PJOK', 'PAI', 'Bahasa Inggris', 'Bahasa Arab', 'Komputer', 'Bahasa Sunda', 'Seni Musik', 'Seni Rupa', 'BTQ', 'Tahfidz'
]);

export const AcademicYearParamSchema = z
  .string()
  .regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran tidak valid, harus format YYYY-YYYY (contoh: 2026-2027)');

export const SafeResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    success: z.boolean(),
    data: dataSchema.optional(),
    error: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional()
  });

