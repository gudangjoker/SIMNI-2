import { z } from 'zod';

export const SchoolSettingsSchema = z.object({
  nama_aplikasi: z.string().min(1, 'Nama aplikasi wajib diisi').max(100),
  tahun_pelajaran: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun pelajaran harus YYYY-YYYY'),
  nama_yayasan: z.string().min(1, 'Nama yayasan wajib diisi').max(200),
  nama_sekolah: z.string().min(1, 'Nama sekolah wajib diisi').max(200),
  status_akreditasi: z.string().min(1, 'Status akreditasi wajib diisi').max(50),
  kota: z.string().min(1, 'Kota wajib diisi').max(100),
  nomor_izin: z.string().min(1, 'Nomor izin wajib diisi').max(100),
  kepala_sekolah: z.string().max(200).optional(),
  nuks_kepala_sekolah: z.string().max(50).optional(),
  wali_kelas: z.string().max(200).optional(),
  nuptk_wali_kelas: z.string().max(50).optional()
});

export type SchoolSettingsInput = z.infer<typeof SchoolSettingsSchema>;
