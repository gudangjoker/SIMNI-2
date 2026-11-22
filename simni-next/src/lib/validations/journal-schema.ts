import { z } from 'zod';
import { ClassIdSchema } from './common-schema';

export const JournalEntrySchema = z.object({
  Tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  Jam_Ke: z
    .string()
    .regex(/^[^/.#$[\]\\]{1,50}$/, 'Jam ke mengandung karakter tidak valid'),
  Mapel: z
    .string()
    .min(1, 'Mata pelajaran wajib diisi')
    .max(100, 'Mata pelajaran maksimal 100 karakter')
    .refine((v) => !/[.#$\[\]\/]/.test(v), 'Nama mapel tidak boleh mengandung karakter terlarang (. # $ [ ] /)'),
  Materi: z.string().min(1, 'Materi pembelajaran wajib diisi').max(4000, 'Materi maksimal 4000 karakter'),
  Keterangan: z.string().max(4000, 'Keterangan maksimal 4000 karakter').default(''),
  Kelas: ClassIdSchema
});

export const ScheduleSlotSchema = z.object({
  Hari: z.enum(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']),
  Jam_Ke: z.string().min(1).max(50),
  Mapel: z.string().min(1).max(100),
  Kelas: ClassIdSchema
});

export type JournalEntryInput = z.infer<typeof JournalEntrySchema>;
export type ScheduleSlotInput = z.infer<typeof ScheduleSlotSchema>;
