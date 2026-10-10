import { z } from 'zod';

export const ClassIdSchema = z.enum([
  '1A', '1B', '2A', '2B', '3A', '3B',
  '4A', '4B', '5A', '5B', '6A', '6B',
  'PJOK'
]);

export const UserRoleSchema = z.enum(['superuser', 'guru_kelas', 'guru_mapel']);

export const SpecialistSubjectSchema = z.enum([
  'PJOK', 'PAI', 'Bahasa Inggris', 'Bahasa Arab', 'Komputer', 'Bahasa Sunda', 'Seni Musik', 'Seni Rupa'
]);

export const SafeResponseSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    success: z.boolean(),
    data: dataSchema.optional(),
    error: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional()
  });
