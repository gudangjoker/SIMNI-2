import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const NoteSchema = z.object({
  Tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  NISN: z.string().regex(/^\d{10}$/, 'NISN harus 10 digit'),
  'Nama Lengkap': z.string().min(1, 'Nama lengkap wajib diisi').max(200, 'Nama lengkap maksimal 200 karakter'),
  Catatan: z.string().min(1, 'Catatan wajib diisi').max(5000, 'Catatan maksimal 5000 karakter'),
  Kelas: ClassIdSchema
});

export type NoteInput = z.infer<typeof NoteSchema>;
