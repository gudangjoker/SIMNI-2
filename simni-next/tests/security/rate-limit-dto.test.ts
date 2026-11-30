import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { rateLimit } from '@/lib/security/rate-limit';
import {
  deepSanitizeRecord,
  toSafeUserDTO,
  toSafeUserListDTO,
  toSafeStudentDTO,
  toSafeStudentMapDTO,
  toSafeSchoolSettingsDTO,
} from '@/lib/security/dto';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

interface RateLimitState {
  count: number;
  resetAt?: number;
}

describe('Security Layer: Rate Limiting & Strict DTO Sanitization', () => {
  describe('Rate Limiter (rate-limit.ts)', () => {
    let mockRef: {
      transaction: ReturnType<typeof vi.fn>;
      get: ReturnType<typeof vi.fn>;
    };
    let mockAdminDatabase: { ref: ReturnType<typeof vi.fn> };
    let state: RateLimitState | null;

    beforeEach(() => {
      vi.clearAllMocks();
      state = null;

      mockRef = {
        transaction: vi.fn(),
        get: vi.fn().mockImplementation(async () => ({
          val: () => state,
        })),
      };

      mockAdminDatabase = {
        ref: vi.fn().mockReturnValue(mockRef),
      };

      vi.mocked(getFirebaseAdmin).mockReturnValue({
        adminDatabase: mockAdminDatabase,
        adminAuth: {},
        adminApp: {},
      } as unknown as ReturnType<typeof getFirebaseAdmin>);
    });

    it('1. Mengizinkan request pertama dalam window', async () => {
      mockRef.transaction.mockImplementation(async (updater: (curr: RateLimitState | null) => RateLimitState | undefined) => {
        state = updater(null) || null;
        return { committed: true, snapshot: { val: () => state } };
      });

      const res = await rateLimit('user-1-ip', 5, 60);
      expect(res.allowed).toBe(true);
      expect(res.retryAfterSec).toBe(0);
      expect(state?.count).toBe(1);
    });

    it('2. Menolak request ketika limit tercapai dan mengembalikan retryAfterSec', async () => {
      // Simulasikan batas tercapai
      state = { count: 5, resetAt: Date.now() + 30000 };
      mockRef.transaction.mockImplementation(async (updater: (curr: RateLimitState | null) => RateLimitState | undefined) => {
        updater(state);
        return { committed: false };
      });

      const res = await rateLimit('user-1-ip', 5, 60);
      expect(res.allowed).toBe(false);
      expect(res.retryAfterSec).toBeGreaterThan(0);
    });

    it('3. Me-reset counter jika window waktu telah kedaluwarsa', async () => {
      const pastState = { count: 5, resetAt: Date.now() - 10000 };
      mockRef.transaction.mockImplementation(async (updater: (curr: RateLimitState | null) => RateLimitState | undefined) => {
        state = updater(pastState) || null;
        return { committed: true, snapshot: { val: () => state } };
      });

      const res = await rateLimit('user-1-ip', 5, 60);
      expect(res.allowed).toBe(true);
      expect(state?.count).toBe(1);
    });

    it('4. Fail-closed: Mengembalikan allowed: false jika database melempar error', async () => {
      mockRef.transaction.mockRejectedValue(new Error('Database disconnected'));

      const res = await rateLimit('user-1-ip', 5, 60);
      expect(res.allowed).toBe(false);
      expect(res.retryAfterSec).toBe(60);
    });

    it('5. Fail-closed: Mengembalikan allowed: false jika uncommitted dan snap over limit', async () => {
      state = { count: 10, resetAt: Date.now() + 15000 };
      mockRef.transaction.mockImplementation(async () => {
        return { committed: false };
      });

      const res = await rateLimit('user-1-ip', 5, 60);
      expect(res.allowed).toBe(false);
      expect(res.retryAfterSec).toBeGreaterThan(0);
    });
  });

  describe('Strict DTO & Deep Sanitization (dto.ts)', () => {
    it('deepSanitizeRecord menangani null, undefined, dan nilai primitif', () => {
      expect(deepSanitizeRecord(null)).toBeNull();
      expect(deepSanitizeRecord(undefined)).toBeUndefined();
      expect(deepSanitizeRecord('text')).toBe('text');
      expect(deepSanitizeRecord(123)).toBe(123);
    });

    it('deepSanitizeRecord menghapus kolom rahasia dan token secara rekursif', () => {
      const dirty = {
        id: 1,
        name: 'Admin',
        password: 'plain_secret',
        passwordHash: 'hash123',
        token: 'jwt_tok',
        sessionToken: 'sess_tok',
        secret: 'my_secret',
        otp: '998877',
        privateKey: 'rsa_key',
        nested: {
          adminKey: 'adm_sec',
          data: 'ok',
          credential: { value: 'forbidden' },
        },
        list: [
          { token: 'abc', safe: true },
          { password: 'def', val: 42 },
        ],
      };

      const cleaned = deepSanitizeRecord(dirty) as Record<string, unknown>;
      expect(cleaned.password).toBeUndefined();
      expect(cleaned.passwordHash).toBeUndefined();
      expect(cleaned.token).toBeUndefined();
      expect(cleaned.sessionToken).toBeUndefined();
      expect(cleaned.secret).toBeUndefined();
      expect(cleaned.otp).toBeUndefined();
      expect(cleaned.privateKey).toBeUndefined();
      const nested = cleaned.nested as Record<string, unknown>;
      expect(nested.adminKey).toBeUndefined();
      expect(nested.credential).toBeUndefined();
      expect(nested.data).toBe('ok');
      const list = cleaned.list as Array<Record<string, unknown>>;
      expect(list[0].token).toBeUndefined();
      expect(list[0].safe).toBe(true);
      expect(list[1].password).toBeUndefined();
      expect(list[1].val).toBe(42);
    });

    it('toSafeUserDTO memvalidasi input dan memformat safe user DTO', () => {
      expect(() => toSafeUserDTO(null)).toThrow('Data pengguna tidak valid');
      expect(() => toSafeUserDTO('invalid')).toThrow('Data pengguna tidak valid');

      const user = toSafeUserDTO({
        uid: 'user_1',
        name: 'Pak Guru',
        email: 'guru@test.com',
        role: 'guru_mapel',
        assignedClass: '3A',
        subject: 'PAI',
        passwordHash: 'secret_hash',
      });

      expect(user).toEqual({
        uid: 'user_1',
        name: 'Pak Guru',
        email: 'guru@test.com',
        role: 'guru_mapel',
        assignedClass: '3A',
        subject: 'PAI',
      });
      expect('passwordHash' in user).toBe(false);
    });

    it('toSafeUserListDTO memproses list pengguna dengan aman', () => {
      expect(toSafeUserListDTO(null)).toEqual([]);
      expect(toSafeUserListDTO('not-array')).toEqual([]);

      const list = toSafeUserListDTO([
        { uid: 'u1', name: 'User 1', email: 'u1@test.com', role: 'admin', assignedClass: '1A' },
      ]);
      expect(list.length).toBe(1);
      expect(list[0].uid).toBe('u1');
    });

    it('toSafeUserListDTO menyertakan status dan registrationId tanpa mengubah DTO sesi', () => {
      const raw = {
        uid: 'u2',
        name: 'Guru Menunggu',
        email: 'u2@test.com',
        role: 'guru_kelas',
        assignedClass: '2A',
        status: 'pending_approval',
        registrationId: 'REG_123',
        sessionVersion: 1,
      };

      const list = toSafeUserListDTO([raw]);
      expect(list[0].status).toBe('pending_approval');
      expect(list[0].registrationId).toBe('REG_123');
      expect('sessionVersion' in list[0]).toBe(false);

      const session = toSafeUserDTO(raw);
      expect('status' in session).toBe(false);
      expect('registrationId' in session).toBe(false);
    });

    it('toSafeStudentDTO memvalidasi dan memetakan record siswa lengkap', () => {
      expect(() => toSafeStudentDTO(null)).toThrow('Data siswa tidak valid');

      const fullStudent = toSafeStudentDTO({
        ID_Siswa: 'S1',
        NISN: '1234567890',
        'Nama Lengkap': 'Ahmad Fauzi',
        Panggilan: 'Ahmad',
        Kelas: '3A',
        Kelompok: 'A',
        foto: 'https://img.com/a.jpg',
        foto_public_id: 'pub_1',
        status: 'Aktif',
        alasanMutasi: 'Pindah',
        sekolahTujuan: 'SD 2',
        tanggalMutasi: '2026-01-01',
        tahunLulus: '2026',
      });

      expect(fullStudent.ID_Siswa).toBe('S1');
      expect(fullStudent.NISN).toBe('1234567890');
      expect(fullStudent['Nama Lengkap']).toBe('Ahmad Fauzi');
      expect(fullStudent.Panggilan).toBe('Ahmad');
      expect(fullStudent.sekolahTujuan).toBe('SD 2');
    });

    it('toSafeStudentMapDTO memproses map siswa dengan aman', () => {
      expect(toSafeStudentMapDTO(null)).toEqual({});
      expect(toSafeStudentMapDTO(undefined)).toEqual({});

      const map = toSafeStudentMapDTO({
        '123': { NISN: '123', 'Nama Lengkap': 'Budi', Kelas: '3A' },
      });
      expect(map['123'].NISN).toBe('123');
      expect(map['123']['Nama Lengkap']).toBe('Budi');
    });

    it('toSafeSchoolSettingsDTO memetakan pengaturan sekolah dengan aman', () => {
      expect(() => toSafeSchoolSettingsDTO(null)).toThrow('Data pengaturan sekolah tidak valid');

      const settings = toSafeSchoolSettingsDTO({
        nama_aplikasi: 'SIMNI',
        tahun_pelajaran: '2026-2027',
        nama_yayasan: 'Yayasan Bina Muda',
        nama_sekolah: 'SDIT',
        status_akreditasi: 'A',
        kota: 'Bandung',
        nomor_izin: '123',
        kepala_sekolah: 'Drs. Fulan',
        nuks_kepala_sekolah: 'NUKS123',
        wali_kelas: 'Ibu Guru',
        nuptk_wali_kelas: 'NUPTK456',
      });

      expect(settings.nama_sekolah).toBe('SDIT');
      expect(settings.kepala_sekolah).toBe('Drs. Fulan');
      expect(settings.wali_kelas).toBe('Ibu Guru');
    });
  });
});
