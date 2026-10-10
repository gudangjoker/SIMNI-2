import { z } from 'zod';

export const SchoolSettingsSchema = z.object({
  nama_aplikasi: z.string().min(1, 'Nama aplikasi wajib diisi'),
  tahun_pelajaran: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun pelajaran harus YYYY-YYYY'),
  nama_yayasan: z.string().min(1, 'Nama yayasan wajib diisi'),
  nama_sekolah: z.string().min(1, 'Nama sekolah wajib diisi'),
  status_akreditasi: z.string().min(1, 'Status akreditasi wajib diisi'),
  kota: z.string().min(1, 'Kota wajib diisi'),
  nomor_izin: z.string().min(1, 'Nomor izin wajib diisi'),
  kepala_sekolah: z.string().optional(),
  nuks_kepala_sekolah: z.string().optional(),
  wali_kelas: z.string().optional(),
  nuptk_wali_kelas: z.string().optional()
});

export type SchoolSettingsInput = z.infer<typeof SchoolSettingsSchema>;
