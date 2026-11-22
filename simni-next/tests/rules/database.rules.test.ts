import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

describe('Firebase Realtime Database Security Rules via Emulator (tests/rules/database.rules.test.ts)', () => {
  let testEnv: RulesTestEnvironment;

  beforeAll(async () => {
    const rulesPath = path.resolve(process.cwd(), 'database.rules.json');
    const rulesContent = fs.readFileSync(rulesPath, 'utf8');

    testEnv = await initializeTestEnvironment({
      projectId: 'simni-rules-test',
      database: {
        rules: rulesContent,
        host: '127.0.0.1',
        port: 9000,
      },
    });

    // Seed mock data with security rules disabled
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.database();
      await db.ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa/0011223344').set({
        NISN: '0011223344',
        Kelas: '1A',
        'Nama Lengkap': 'Ahmad Fauzi',
      });
      await db.ref('workspaces/ws_kelas1a/academicYears/2026-2027/Catatan/cat1').set({
        NISN: '0011223344',
        catatan: 'Catatan rahasia wali kelas',
      });
      await db.ref('workspaces/ws_kelas1b/academicYears/2026-2027/Siswa/0011223355').set({
        NISN: '0011223355',
        Kelas: '1B',
        'Nama Lengkap': 'Budi Santoso',
      });
      await db.ref('workspaces/ws_kelas2b/academicYears/2026-2027/Siswa/0011223366').set({
        NISN: '0011223366',
        Kelas: '2B',
        'Nama Lengkap': 'Citra Kirana',
      });
      await db.ref('workspaces/ws_kelas4a/academicYears/2026-2027/Siswa/0011223377').set({
        NISN: '0011223377',
        Kelas: '4A',
        'Nama Lengkap': 'Dimas Anggara',
      });
      await db.ref('administrativeOperations/accounts/users/usr1').set({ uid: 'usr1' });
      await db.ref('auditLogs/log1').set({ action: 'LOGIN' });
      await db.ref('academicArchives/arc1').set({ year: '2025-2026' });
    });
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  it('a. tanpa auth: baca /workspaces/ws_kelas1a -> gagal', async () => {
    const unauthed = testEnv.unauthenticatedContext();
    await assertFails(unauthed.database().ref('workspaces/ws_kelas1a').get());
  });

  it('b. guru_kelas 1A: baca ws_kelas1a -> berhasil; baca ws_kelas1b -> gagal', async () => {
    const guru1A = testEnv.authenticatedContext('uid_guru1a', {
      role: 'guru_kelas',
      workspaceId: 'ws_kelas1a',
      assignedClass: '1A',
    });
    await assertSucceeds(guru1A.database().ref('workspaces/ws_kelas1a').get());
    await assertFails(guru1A.database().ref('workspaces/ws_kelas1b').get());
  });

  it('c1. guru_mapel: baca root /workspaces/ws_kelas1a -> GAGAL (terkunci di level granular)', async () => {
    const guruMapel = testEnv.authenticatedContext('uid_mapel_pjok1', {
      role: 'guru_mapel',
      workspaceId: 'ws_pjok_123',
      subject: 'PJOK',
      gradeLevel: '1-3',
    });
    await assertFails(guruMapel.database().ref('workspaces/ws_kelas1a').get());
    await assertFails(guruMapel.database().ref('workspaces/ws_pjok_123').get());
  });

  it('c2. guru_mapel (1-3): baca Siswa ws_kelas1a & ws_kelas2b -> berhasil; ws_kelas4a -> gagal', async () => {
    const guruMapel1 = testEnv.authenticatedContext('uid_mapel_pjok1', {
      role: 'guru_mapel',
      workspaceId: 'ws_pjok_123',
      subject: 'PJOK',
      gradeLevel: '1-3',
    });
    await assertSucceeds(guruMapel1.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa').get());
    await assertSucceeds(guruMapel1.database().ref('workspaces/ws_kelas2b/academicYears/2026-2027/Siswa').get());
    await assertFails(guruMapel1.database().ref('workspaces/ws_kelas4a/academicYears/2026-2027/Siswa').get());
  });

  it('c3. guru_mapel (4-6): baca Siswa ws_kelas4a -> berhasil; ws_kelas1a -> gagal', async () => {
    const guruMapel2 = testEnv.authenticatedContext('uid_mapel_pjok2', {
      role: 'guru_mapel',
      workspaceId: 'ws_pjok_123',
      subject: 'PJOK',
      gradeLevel: '4-6',
    });
    await assertSucceeds(guruMapel2.database().ref('workspaces/ws_kelas4a/academicYears/2026-2027/Siswa').get());
    await assertFails(guruMapel2.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa').get());
  });

  it('c4. guru_mapel: baca Catatan rahasia wali kelas -> GAGAL MUTLAK', async () => {
    const guruMapel = testEnv.authenticatedContext('uid_mapel_pai1', {
      role: 'guru_mapel',
      workspaceId: 'ws_pjok_123',
      subject: 'PAI',
      gradeLevel: '1-3',
    });
    await assertFails(guruMapel.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Catatan').get());
    await assertFails(guruMapel.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/LPS').get());
    await assertFails(guruMapel.database().ref('workspaces/ws_pjok_123/academicYears/2026-2027/Catatan').get());
    await assertFails(guruMapel.database().ref('workspaces/ws_pjok_123/academicYears/2026-2027/LPS').get());

    const guruMapelWithClassWs = testEnv.authenticatedContext('uid_mapel_ws1a', {
      role: 'guru_mapel',
      workspaceId: 'ws_kelas1a',
      subject: 'PJOK',
      gradeLevel: '1-3',
    });
    await assertFails(guruMapelWithClassWs.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Catatan').get());
    await assertFails(guruMapelWithClassWs.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/LPS').get());
  });

  it('d1. kepala_sekolah: baca semua workspace -> berhasil', async () => {
    const kepsek = testEnv.authenticatedContext('uid_kepsek', {
      role: 'kepala_sekolah',
    });
    await assertSucceeds(kepsek.database().ref('workspaces/ws_kelas1a').get());
    await assertSucceeds(kepsek.database().ref('workspaces/ws_kelas1b').get());
    await assertSucceeds(kepsek.database().ref('workspaces/ws_kelas4a').get());
  });

  it('d2. operator: baca Siswa di semua kelas -> berhasil; baca Catatan -> gagal', async () => {
    const operator = testEnv.authenticatedContext('uid_operator', {
      role: 'operator',
    });
    await assertSucceeds(operator.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa').get());
    await assertSucceeds(operator.database().ref('workspaces/ws_kelas4a/academicYears/2026-2027/Siswa').get());
    await assertFails(operator.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Catatan').get());
  });

  it('d3. superuser: baca semua workspace -> berhasil', async () => {
    const superuser = testEnv.authenticatedContext('uid_superuser', {
      role: 'superuser',
    });
    await assertSucceeds(superuser.database().ref('workspaces/ws_kelas1a').get());
    await assertSucceeds(superuser.database().ref('workspaces/ws_kelas1b').get());
    await assertSucceeds(superuser.database().ref('workspaces/ws_kelas4a').get());
  });

  it('e. SEMUA peran: set ke /workspaces/ws_kelas1a/anything -> gagal (write hanya via server admin)', async () => {
    const unauthed = testEnv.unauthenticatedContext();
    const guru1A = testEnv.authenticatedContext('uid_guru1a', {
      role: 'guru_kelas',
      workspaceId: 'ws_kelas1a',
      assignedClass: '1A',
    });
    const guruMapel = testEnv.authenticatedContext('uid_mapel', {
      role: 'guru_mapel',
      subject: 'PAI',
    });
    const superuser = testEnv.authenticatedContext('uid_superuser', {
      role: 'superuser',
    });

    await assertFails(unauthed.database().ref('workspaces/ws_kelas1a/anything').set({ data: 1 }));
    await assertFails(guru1A.database().ref('workspaces/ws_kelas1a/anything').set({ data: 1 }));
    await assertFails(guruMapel.database().ref('workspaces/ws_kelas1a/anything').set({ data: 1 }));
    await assertFails(superuser.database().ref('workspaces/ws_kelas1a/anything').set({ data: 1 }));
  });

  it('f. SEMUA peran: baca /administrativeOperations, /auditLogs, /academicArchives -> gagal', async () => {
    const superuser = testEnv.authenticatedContext('uid_superuser', {
      role: 'superuser',
    });
    const guru1A = testEnv.authenticatedContext('uid_guru1a', {
      role: 'guru_kelas',
      workspaceId: 'ws_kelas1a',
      assignedClass: '1A',
    });

    await assertFails(superuser.database().ref('administrativeOperations').get());
    await assertFails(superuser.database().ref('auditLogs').get());
    await assertFails(superuser.database().ref('academicArchives').get());
    await assertFails(guru1A.database().ref('administrativeOperations').get());
    await assertFails(guru1A.database().ref('auditLogs').get());
    await assertFails(guru1A.database().ref('academicArchives').get());
  });

  it('g. akun terautentikasi TANPA claims: baca workspace manapun atau Jadwal -> gagal', async () => {
    const noClaimsUser = testEnv.authenticatedContext('uid_no_claims', {});
    await assertFails(noClaimsUser.database().ref('workspaces/ws_kelas1a').get());
    await assertFails(noClaimsUser.database().ref('workspaces/ws_kelas1b').get());
    await assertFails(noClaimsUser.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Jadwal').get());
  });

  it('c5. guru_mapel dengan gradeLevel null: baca Siswa atau Jadwal -> gagal (fail-closed)', async () => {
    const guruMapelNoGrade = testEnv.authenticatedContext('uid_mapel_nograde', {
      role: 'guru_mapel',
      subject: 'PJOK',
      gradeLevel: null,
    });
    await assertFails(guruMapelNoGrade.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa').get());
    await assertFails(guruMapelNoGrade.database().ref('workspaces/ws_kelas1a/academicYears/2026-2027/Jadwal').get());
    await assertFails(guruMapelNoGrade.database().ref('workspaces/ws_kelas1a/settings/identity').get());
  });

  it('h. validasi settings/identity: set tanpa field wajib -> gagal', async () => {
    const superuser = testEnv.authenticatedContext('uid_superuser', {
      role: 'superuser',
    });
    await assertFails(
      superuser.database().ref('workspaces/ws_kelas1a/settings/identity').set({
        kota: 'Jakarta',
      })
    );
  });

  it('i. indeks: query orderByChild(NISN) pada Siswa berhasil dieksekusi', async () => {
    const guru1A = testEnv.authenticatedContext('uid_guru1a', {
      role: 'guru_kelas',
      workspaceId: 'ws_kelas1a',
      assignedClass: '1A',
    });
    const snap = await assertSucceeds(
      guru1A
        .database()
        .ref('workspaces/ws_kelas1a/academicYears/2026-2027/Siswa')
        .orderByChild('NISN')
        .equalTo('0011223344')
        .get()
    );
    expect(snap.exists()).toBe(true);
  });
});
