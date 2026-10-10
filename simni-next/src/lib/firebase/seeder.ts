import { getFirebaseAdmin } from './admin';
import { ALL_WORKSPACES } from '../auth/workspace-registry';
import { PRESET_ACCOUNTS, INITIAL_PROPOSALS, INITIAL_ALUMNI, INITIAL_MUTATIONS } from '../auth/access-policy';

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
    const updates: Record<string, unknown> = {};

    // 1. Administrative operations initialization
    updates['administrativeOperations/accounts/users'] = PRESET_ACCOUNTS;
    updates['administrativeOperations/promotions/proposals'] = INITIAL_PROPOSALS;
    updates['administrativeOperations/alumni/records'] = INITIAL_ALUMNI;
    updates['administrativeOperations/mutations/records'] = INITIAL_MUTATIONS;

    // 2. Workspaces initialization with default settings and empty collections
    for (const ws of ALL_WORKSPACES) {
      updates[`workspaces/${ws.workspaceId}/settings/identity`] = {
        ...DEFAULT_SETTINGS,
        wali_kelas: `Guru Kelas ${ws.classId}`
      };
    }

    await adminDatabase.ref().update(updates);
    return { success: true, message: 'Database baseline seeded successfully' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Seeder execution error:', msg);
    return { success: false, message: msg };
  }
}
