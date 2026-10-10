import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  dalGet,
  dalSet,
  dalUpdate,
  dalRemove,
  dalGetAdministrative,
  dalSetAdministrative,
  DalError
} from '@/lib/dal/core';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: vi.fn(),
}));

describe('Data Access Layer (DAL) Fail-Closed Integrity & Error Handling', () => {
  const mockRef = {
    get: vi.fn(),
    set: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  const mockAdminDatabase = {
    ref: vi.fn().mockReturnValue(mockRef),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAdminDatabase.ref.mockReturnValue(mockRef);
    vi.mocked(getFirebaseAdmin).mockReturnValue({
      adminDatabase: mockAdminDatabase,
      adminAuth: {},
      adminApp: {},
    } as unknown as ReturnType<typeof getFirebaseAdmin>);
  });

  describe('Fail-Closed: adminDatabase throws -> DAL MUST throw, never return true', () => {
    it('1. dalSet melempar DalError saat adminDatabase.set() melempar error', async () => {
      mockRef.set.mockRejectedValue(new Error('Firebase network connection severed.'));

      await expect(
        dalSet('Siswa/0123456789', { nama: 'Budi' }, '1A', '2026-2027')
      ).rejects.toThrow(DalError);

      try {
        await dalSet('Siswa/0123456789', { nama: 'Budi' }, '1A', '2026-2027');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DalError);
        const dalErr = err as DalError;
        expect(dalErr.code).toBe('WRITE_FAILED');
        expect(dalErr.message).toMatch(/Gagal menyimpan data ke path/);
      }
    });

    it('2. dalUpdate melempar DalError saat adminDatabase.update() melempar error', async () => {
      mockRef.update.mockRejectedValue(new Error('Permission denied or quota exceeded.'));

      await expect(
        dalUpdate({ 'Siswa/0123456789/status': 'Lulus' }, '1A', '2026-2027')
      ).rejects.toThrow(DalError);

      try {
        await dalUpdate({ 'Siswa/0123456789/status': 'Lulus' }, '1A', '2026-2027');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DalError);
        const dalErr = err as DalError;
        expect(dalErr.code).toBe('UPDATE_FAILED');
      }
    });

    it('3. dalRemove melempar DalError saat adminDatabase.remove() melempar error', async () => {
      mockRef.remove.mockRejectedValue(new Error('Write operation timed out.'));

      await expect(
        dalRemove('Siswa/0123456789', '1A', '2026-2027')
      ).rejects.toThrow(DalError);

      try {
        await dalRemove('Siswa/0123456789', '1A', '2026-2027');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DalError);
        const dalErr = err as DalError;
        expect(dalErr.code).toBe('DELETE_FAILED');
      }
    });

    it('4. dalGet melempar DalError saat adminDatabase.get() melempar error', async () => {
      mockRef.get.mockRejectedValue(new Error('Database unavailable.'));

      await expect(
        dalGet('Siswa', '1A', '2026-2027')
      ).rejects.toThrow(DalError);

      try {
        await dalGet('Siswa', '1A', '2026-2027');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(DalError);
        const dalErr = err as DalError;
        expect(dalErr.code).toBe('READ_FAILED');
      }
    });

    it('5. dalSetAdministrative & dalGetAdministrative melempar DalError jika gagal', async () => {
      mockRef.set.mockRejectedValue(new Error('Database write error'));
      await expect(dalSetAdministrative('otp/test', { code: '123' })).rejects.toThrow(DalError);

      mockRef.get.mockRejectedValue(new Error('Database read error'));
      await expect(dalGetAdministrative('otp/test')).rejects.toThrow(DalError);
    });
  });

  describe('Happy Path: Operasi berhasil', () => {
    it('6. dalSet mengembalikan true saat penulisan berhasil', async () => {
      mockRef.set.mockResolvedValue(undefined);

      const result = await dalSet('Siswa/0123456789', { nama: 'Ahmad' }, '1A', '2026-2027');
      expect(result).toBe(true);
      expect(mockRef.set).toHaveBeenCalledWith({ nama: 'Ahmad' });
    });

    it('7. dalGet mengembalikan data dari snapshot jika ada, atau null jika tidak ada', async () => {
      mockRef.get.mockResolvedValue({
        exists: () => true,
        val: () => ({ nama: 'Ahmad' }),
      });

      const data = await dalGet<{ nama: string }>('Siswa/0123456789', '1A', '2026-2027');
      expect(data).toEqual({ nama: 'Ahmad' });

      // Kasus tidak ada data
      mockRef.get.mockResolvedValue({
        exists: () => false,
        val: () => null,
      });

      const emptyData = await dalGet('Siswa/9999999999', '1A', '2026-2027');
      expect(emptyData).toBeNull();
    });

    it('8. dalUpdate mengembalikan true saat update berhasil', async () => {
      mockRef.update.mockResolvedValue(undefined);

      const result = await dalUpdate({ 'Siswa/0123456789/nama': 'Ahmad Baru' }, '1A', '2026-2027');
      expect(result).toBe(true);
      expect(mockRef.update).toHaveBeenCalled();
    });

    it('9. dalRemove mengembalikan true saat penghapusan berhasil', async () => {
      mockRef.remove.mockResolvedValue(undefined);

      const result = await dalRemove('Siswa/0123456789', '1A', '2026-2027');
      expect(result).toBe(true);
      expect(mockRef.remove).toHaveBeenCalled();
    });
  });
});
