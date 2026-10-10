import { z } from 'zod';

export const AcademicYearStatusSchema = z.enum(['draft', 'active', 'closed', 'archived']);
export const AcademicYearSemesterSchema = z.union([z.literal(1), z.literal(2)]);

export const AcademicYearSchema = z.object({
  id: z.string().min(1, 'ID Tahun Ajaran wajib diisi.'),
  name: z.string().regex(/^\d{4}\/\d{4}$/, 'Format tahun ajaran harus YYYY/YYYY (contoh: 2024/2025).'),
  semester: AcademicYearSemesterSchema,
  status: AcademicYearStatusSchema,
  isLocked: z.boolean().default(false),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal awal harus YYYY-MM-DD.'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal akhir harus YYYY-MM-DD.'),
  version: z.number().int().nonnegative().default(1),
  createdAt: z.string().datetime().or(z.string().min(1)),
  updatedAt: z.string().datetime().or(z.string().min(1)),
  closedAt: z.string().optional(),
  archivedAt: z.string().optional(),
  notes: z.string().max(500).optional()
});

export const CreateAcademicYearSchema = AcademicYearSchema.omit({
  version: true,
  createdAt: true,
  updatedAt: true,
  closedAt: true,
  archivedAt: true
});

export const UpdateAcademicYearStatusSchema = z.object({
  id: z.string().min(1),
  status: AcademicYearStatusSchema,
  notes: z.string().max(500).optional()
});
