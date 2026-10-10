import { getFirebaseAdmin } from './admin';
import { ALL_WORKSPACES } from '../auth/workspace-registry';
import { PRESET_ACCOUNTS, INITIAL_PROPOSALS, INITIAL_ALUMNI, INITIAL_MUTATIONS } from '../auth/access-policy';
import { Student } from '@/types/student';
import { LearningObjective } from '@/types/grade';

const SEED_STUDENTS_3A: Record<string, Student> = {
  '0133456701': { ID_Siswa: 'SISWA_3A_01', NISN: '0133456701', 'Nama Lengkap': 'Athallah Hafiz Ramdani', Panggilan: 'Athallah', Kelas: '3A', Kelompok: 'Kelompok Shiddiq', status: 'aktif' },
  '0133456702': { ID_Siswa: 'SISWA_3A_02', NISN: '0133456702', 'Nama Lengkap': 'Ayken Rayhan Razzad', Panggilan: 'Ayken', Kelas: '3A', Kelompok: 'Kelompok Amanah', status: 'aktif' },
  '0133456703': { ID_Siswa: 'SISWA_3A_03', NISN: '0133456703', 'Nama Lengkap': 'Danu Sena Adji', Panggilan: 'Danu', Kelas: '3A', Kelompok: 'Kelompok Fathonah', status: 'aktif' },
  '0133456704': { ID_Siswa: 'SISWA_3A_04', NISN: '0133456704', 'Nama Lengkap': 'Hakam Irhab Munib', Panggilan: 'Hakam', Kelas: '3A', Kelompok: 'Kelompok Tabligh', status: 'aktif' },
  '0133456705': { ID_Siswa: 'SISWA_3A_05', NISN: '0133456705', 'Nama Lengkap': 'Mouri Glazy Atreya', Panggilan: 'Mouri', Kelas: '3A', Kelompok: 'Kelompok Shiddiq', status: 'aktif' },
  '0133456706': { ID_Siswa: 'SISWA_3A_06', NISN: '0133456706', 'Nama Lengkap': 'Raden Anaking Muhammad Jaluna Firmansyah', Panggilan: 'Jaluna', Kelas: '3A', Kelompok: 'Kelompok Amanah', status: 'aktif' },
  '0133456707': { ID_Siswa: 'SISWA_3A_07', NISN: '0133456707', 'Nama Lengkap': 'Shakila Karaputri Prabowo', Panggilan: 'Shakila', Kelas: '3A', Kelompok: 'Kelompok Khadijah', status: 'aktif' }
};

const SEED_TP_3A: Record<string, LearningObjective> = {
  'TP_01': { ID_mapel: 'TP_01', kode_tp: 'MAT-3.1', mapel: 'Matematika', bab: 'Bab 1', semester: '1', deskripsi: 'Mengenal bilangan cacah sampai 1.000 dan operasi hitung penjumlahan.' },
  'TP_02': { ID_mapel: 'TP_02', kode_tp: 'BIN-3.1', mapel: 'Bahasa Indonesia', bab: 'Bab 1', semester: '1', deskripsi: 'Menyimak teks narasi dan menemukan gagasan pokok secara mandiri.' },
  'TP_03': { ID_mapel: 'TP_03', kode_tp: 'PAI-3.1', mapel: 'Pendidikan Agama Islam', bab: 'Bab 1', semester: '1', deskripsi: 'Membaca Surah An-Nasr dan Al-Kautsar dengan tartil dan tajwid tepat.' }
};

const DEFAULT_SETTINGS = {
  nama_aplikasi: 'SIMNI Administrasi Kelas',
  tahun_pelajaran: '2026-2027',
  nama_yayasan: 'Yayasan Sosial dan Pendidikan Bina Muda',
  nama_sekolah: 'SDIT Bina Muda Cicalengka',
  status_akreditasi: 'A',
  kota: 'Cicalengka',
  nomor_izin: 'No.421.2/1143-Disdikbud/2011'
};

export async function seedBaselineDatabase(): Promise<{ success: boolean; message: string }> {
  try {
    const { adminDatabase } = getFirebaseAdmin();
    const academicYear = '2026-2027';
    const updates: Record<string, unknown> = {};

    // 1. Administrative operations
    updates['administrativeOperations/accounts/users'] = PRESET_ACCOUNTS;
    updates['administrativeOperations/promotions/proposals'] = INITIAL_PROPOSALS;
    updates['administrativeOperations/alumni/records'] = INITIAL_ALUMNI;
    updates['administrativeOperations/mutations/records'] = INITIAL_MUTATIONS;

    // 2. Workspaces initialization
    for (const ws of ALL_WORKSPACES) {
      updates[`workspaces/${ws.workspaceId}/settings/identity`] = {
        ...DEFAULT_SETTINGS,
        wali_kelas: `Guru Kelas ${ws.classId}`
      };

      if (ws.classId === '3A') {
        updates[`workspaces/${ws.workspaceId}/academicYears/${academicYear}/Siswa`] = SEED_STUDENTS_3A;
        updates[`workspaces/${ws.workspaceId}/academicYears/${academicYear}/Mapel_TP`] = SEED_TP_3A;
      }
    }

    await adminDatabase.ref().update(updates);
    return { success: true, message: 'Database seeded successfully' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Seeder execution error:', msg);
    return { success: false, message: msg };
  }
}
