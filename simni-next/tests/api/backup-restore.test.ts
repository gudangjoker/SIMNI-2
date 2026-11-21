import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST, PUT } from '@/app/api/admin/backup/route';
import { requireAuth } from '@/lib/auth/server-session';
import { computeCanonicalChecksum } from '@/lib/backup/backup-checksum';

// In-memory mock store for Firebase Realtime Database
const rtdbStore: Record<string, unknown> = {};

const mockAdminDatabase = {
  ref: vi.fn((path: string) => ({
    get: vi.fn(async () => {
      // Direct match
      if (path in rtdbStore) {
        return {
          val: () => rtdbStore[path],
          exists: () => rtdbStore[path] !== null && rtdbStore[path] !== undefined,
        };
      }
      // If root path is requested, build a combined object or return root
      if (path === '/' || path === '') {
        return {
          val: () => rtdbStore['/'] || { workspaces: { ws_kelas1a: rtdbStore['workspaces/ws_kelas1a'] } },
          exists: () => true,
        };
      }
      return {
        val: () => null,
        exists: () => false,
      };
    }),
    set: vi.fn(async (value: unknown) => {
      rtdbStore[path] = value;
    }),
  })),
};

vi.mock('@/lib/firebase/admin', () => ({
  getFirebaseAdmin: () => ({
    adminDatabase: mockAdminDatabase,
    adminAuth: {},
    adminApp: {},
  }),
}));

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
}));

describe('Server-Side Backup and Restore API (tests/api/backup-restore.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(rtdbStore)) {
      delete rtdbStore[key];
    }

    // Seed mock data
    rtdbStore['workspaces/ws_kelas1a'] = {
      settings: {
        identity: {
          nama_aplikasi: 'SIMNI SD',
          tahun_pelajaran: '2026/2027',
        },
      },
      academicYears: {
        '2026-2027': {
          Siswa: {
            '001': { NISN: '001', Nama: 'Budi' },
          },
        },
      },
    };
    rtdbStore['/'] = {
      workspaces: {
        ws_kelas1a: rtdbStore['workspaces/ws_kelas1a'],
      },
      academicArchives: {
        pre_restore_old: { timestamp: 1000, data: { old: true } },
      },
      auditLogs: {
        backup_history: { '1000': { status: 'success' } },
      },
    };
  });

  describe('a. Non-superuser -> 403', () => {
    it('menolak panggilan POST dari peran guru_kelas dengan status 403', async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        session: {
          uid: 'GURU_1A_UID',
          name: 'Guru Kelas 1A',
          email: 'guru1a@sekolah.id',
          role: 'guru_kelas',
          assignedClass: '1A',
        },
        error: "Akses ditolak: Peran 'guru_kelas' tidak memiliki izin untuk tindakan ini.",
        status: 403,
      });

      const req = new NextRequest('http://localhost:3000/api/admin/backup?scope=workspace', {
        method: 'POST',
      });

      const res = await POST(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toContain('Akses ditolak');
    });

    it('menolak panggilan PUT dari peran guru_mapel dengan status 403', async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        session: {
          uid: 'GURU_MAPEL_UID',
          name: 'Guru PAI',
          email: 'mapel@sekolah.id',
          role: 'guru_mapel',
          assignedClass: '1A',
        },
        error: "Akses ditolak: Peran 'guru_mapel' tidak memiliki izin untuk tindakan ini.",
        status: 403,
      });

      const req = new NextRequest('http://localhost:3000/api/admin/backup', {
        method: 'PUT',
        body: JSON.stringify({ version: '2.0', data: {} }),
      });

      const res = await PUT(req);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toContain('Akses ditolak');
    });
  });

  describe('b. Ekspor menghasilkan JSON dengan format yang benar dan checksum valid', () => {
    it('menghasilkan payload ekspor versi 2.0 dengan checksum kanonik dan mencatat audit history', async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        session: {
          uid: 'SUPERUSER_UID',
          name: 'Super Administrator',
          email: 'admin@sekolah.id',
          role: 'superuser',
          assignedClass: '1A',
        },
      });

      const req = new NextRequest(
        'http://localhost:3000/api/admin/backup?scope=workspace&workspaceId=ws_kelas1a',
        { method: 'POST' }
      );

      const res = await POST(req);
      expect(res.status).toBe(200);

      const payload = await res.json();
      expect(payload.success).toBe(true);
      expect(payload.version).toBe('2.0');
      expect(payload.exportedBy).toBe('SUPERUSER_UID');
      expect(payload.scope).toBe('workspace');
      expect(typeof payload.exportedAt).toBe('string');
      expect(payload.data).toBeDefined();

      // Checksum kanonik harus valid dan cocok dengan data
      const calculatedChecksum = computeCanonicalChecksum(payload.data);
      expect(payload.checksum).toBe(calculatedChecksum);

      // Verifikasi riwayat backup dicatat ke auditLogs/backup_history
      const backupHistoryKeys = Object.keys(rtdbStore).filter((k) =>
        k.startsWith('auditLogs/backup_history/')
      );
      expect(backupHistoryKeys.length).toBeGreaterThan(0);
      const historyEntry = rtdbStore[backupHistoryKeys[0]] as Record<string, unknown>;
      expect(historyEntry.status).toBe('success');
      expect(historyEntry.checksum).toBe(calculatedChecksum);
      expect(historyEntry.exportedBy).toBe('SUPERUSER_UID');
    });
  });

  describe('c. Restore dengan checksum yang dirusak -> 400 (checksum mismatch)', () => {
    it('menolak restore versi 2.0 dengan checksum tidak valid', async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        session: {
          uid: 'SUPERUSER_UID',
          name: 'Super Administrator',
          email: 'admin@sekolah.id',
          role: 'superuser',
          assignedClass: '1A',
        },
      });

      const restoreData = {
        workspaces: {
          ws_kelas1a: {
            settings: { identity: { nama_aplikasi: 'SIMNI Manipulated' } },
          },
        },
      };

      const req = new NextRequest('http://localhost:3000/api/admin/backup', {
        method: 'PUT',
        body: JSON.stringify({
          version: '2.0',
          checksum: 'fake_tampered_hash_1234567890abcdef',
          data: restoreData,
        }),
      });

      const res = await PUT(req);
      expect(res.status).toBe(400);

      const json = await res.json();
      expect(json.success).toBe(false);
      expect(json.error).toContain('checksum mismatch');
    });
  });

  describe('d. Restore yang valid -> berhasil, dan pre-restore snapshot tercipta', () => {
    it('berhasil memulihkan data valid, membuat pre-restore snapshot, dan menulis restore history', async () => {
      vi.mocked(requireAuth).mockResolvedValue({
        session: {
          uid: 'SUPERUSER_UID',
          name: 'Super Administrator',
          email: 'admin@sekolah.id',
          role: 'superuser',
          assignedClass: '1A',
        },
      });

      const targetData = {
        workspaces: {
          ws_kelas1a: {
            settings: {
              identity: {
                nama_aplikasi: 'SIMNI SD Restored',
                tahun_pelajaran: '2026/2027',
              },
            },
            academicYears: {
              '2026-2027': {
                Siswa: {
                  '002': { NISN: '002', Nama: 'Siti' },
                },
              },
            },
          },
        },
      };

      const validChecksum = computeCanonicalChecksum(targetData);

      const req = new NextRequest('http://localhost:3000/api/admin/backup', {
        method: 'PUT',
        body: JSON.stringify({
          version: '2.0',
          checksum: validChecksum,
          data: targetData,
        }),
      });

      const res = await PUT(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.restored).toBe(true);

      // Verifikasi pre-restore snapshot tercipta di academicArchives/pre_restore_*
      const snapshotKeys = Object.keys(rtdbStore).filter((k) =>
        k.startsWith('academicArchives/pre_restore_')
      );
      expect(snapshotKeys.length).toBe(1);
      const snapshotEntry = rtdbStore[snapshotKeys[0]] as Record<string, unknown>;
      expect(snapshotEntry.initiatedBy).toBe('SUPERUSER_UID');
      expect(snapshotEntry.data).toBeDefined();
      const snapData = snapshotEntry.data as Record<string, unknown>;
      expect(snapData.workspaces).toBeDefined();
      expect(snapData.academicArchives).toBeUndefined();
      expect(snapData.auditLogs).toBeUndefined();

      // Verifikasi data baru diterapkan ke workspaces/ws_kelas1a
      expect(rtdbStore['workspaces/ws_kelas1a']).toEqual(targetData.workspaces.ws_kelas1a);

      // Verifikasi riwayat restore dicatat ke auditLogs/restore_history/*
      const restoreHistoryKeys = Object.keys(rtdbStore).filter((k) =>
        k.startsWith('auditLogs/restore_history/')
      );
      expect(restoreHistoryKeys.length).toBe(1);
      const historyEntry = rtdbStore[restoreHistoryKeys[0]] as Record<string, unknown>;
      expect(historyEntry.status).toBe('success');
      expect(historyEntry.version).toBe('2.0');
      expect(historyEntry.checksum).toBe(validChecksum);
      expect(historyEntry.restoredBy).toBe('SUPERUSER_UID');
    });
  });
});
