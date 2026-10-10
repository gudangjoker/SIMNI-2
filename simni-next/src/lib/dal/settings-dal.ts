import 'server-only';
import { dalGet, dalSet } from './core';
import { ClassId } from '@/types/auth';
import { SchoolSettings } from '@/types/settings';

const DEFAULT_SETTINGS: SchoolSettings = {
  nama_aplikasi: 'SIMNI Administrasi Kelas',
  tahun_pelajaran: '2026-2027',
  nama_yayasan: 'Yayasan Sosial dan Pendidikan Bina Muda',
  nama_sekolah: 'SDIT Bina Muda Cicalengka',
  status_akreditasi: 'A',
  kota: 'Cicalengka',
  nomor_izin: 'No.421.2/1143-Disdikbud/2011'
};

export async function getSchoolSettingsDAL(classId: ClassId, academicYear: string): Promise<SchoolSettings> {
  const data = await dalGet<SchoolSettings>('Pengaturan/Identitas', classId, academicYear);
  return data || DEFAULT_SETTINGS;
}

export async function saveSchoolSettingsDAL(settings: SchoolSettings, classId: ClassId, academicYear: string): Promise<boolean> {
  return await dalSet('Pengaturan/Identitas', settings, classId, academicYear);
}
