import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as postJournal } from '@/app/api/journal/route';
import { POST as postDocuments } from '@/app/api/documents/route';
import { requireAuth } from '@/lib/auth/server-session';
import { dalSet, dalRemove } from '@/lib/dal/core';

vi.mock('@/lib/auth/server-session', () => ({
  requireAuth: vi.fn(),
}));

vi.mock('@/lib/dal/core', () => ({
  dalSet: vi.fn().mockResolvedValue(true),
  dalRemove: vi.fn().mockResolvedValue(true),
  dalGet: vi.fn().mockResolvedValue({}),
  DalError: class DalError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'DalError';
    }
  },
}));

vi.mock('@/lib/audit/audit-service', () => ({
  logAuditEvent: vi.fn().mockResolvedValue(undefined),
}));

describe('Journal & Documents Authorization Defense (tests/api/journal-documents-route.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(requireAuth).mockResolvedValue({
      session: {
        uid: 'GURU_1A_UID',
        name: 'Wali Kelas 1A',
        email: 'guru1a@sekolah.id',
        role: 'guru_kelas',
        assignedClass: '1A',
      },
    });
  });

  describe('/api/journal authorization defense', () => {
    it('1. delete_entry pada kelas lain (1B) oleh guru 1A ditolak dengan 403', async () => {
      const payload = {
        action: 'delete_entry',
        id: 'JUR_001',
        classId: '1B',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/journal', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postJournal(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Akses ditolak');
      expect(dalRemove).not.toHaveBeenCalled();
    });

    it('2. save_slot pada kelas lain (1B) oleh guru 1A ditolak dengan 403', async () => {
      const payload = {
        action: 'save_slot',
        key: 'SLOT_001',
        slot: {
          Hari: 'Senin',
          Jam_Ke: '1-2',
          Mapel: 'Matematika',
          Kelas: '1B',
        },
        classId: '1B',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/journal', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postJournal(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Akses ditolak');
      expect(dalSet).not.toHaveBeenCalled();
    });

    it('3. delete_entry pada kelas sendiri (1A) berhasil diproses', async () => {
      const payload = {
        action: 'delete_entry',
        id: 'JUR_001',
        classId: '1A',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/journal', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postJournal(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(dalRemove).toHaveBeenCalledWith('Jurnal/JUR_001', '1A', '2026-2027');
    });

    it('4. save_slot pada kelas sendiri (1A) berhasil disimpan', async () => {
      const payload = {
        action: 'save_slot',
        key: 'SLOT_001',
        slot: {
          Hari: 'Senin',
          Jam_Ke: '1-2',
          Mapel: 'Matematika',
          Kelas: '1A',
        },
        classId: '1A',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/journal', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postJournal(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(dalSet).toHaveBeenCalledWith('Jadwal/SLOT_001', payload.slot, '1A', '2026-2027');
    });

    it('5. delete_entry dengan id mata pelajaran multi-kata (mengandung spasi) berhasil diproses', async () => {
      const payload = {
        action: 'delete_entry',
        id: '2026-07-20_1_Bahasa Inggris',
        classId: '1A',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/journal', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postJournal(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(dalRemove).toHaveBeenCalledWith('Jurnal/2026-07-20_1_Bahasa Inggris', '1A', '2026-2027');
    });
  });

  describe('/api/documents authorization defense', () => {
    it('1. save dokumen pada kelas lain (1B) oleh guru 1A ditolak dengan 403', async () => {
      const payload = {
        action: 'save',
        document: {
          ID_dokumen: 'DOC_001',
          Nama: 'Modul Bahasa Indonesia',
          Kategori: 'Modul Ajar',
          Deskripsi: 'Modul ajar kelas 1B',
          url_file: 'https://res.cloudinary.com/simni/raw/upload/v1/modul.pdf',
          public_id: 'simni/doc_001',
          bytes: 51200,
        },
        classId: '1B',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postDocuments(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Akses ditolak');
      expect(dalSet).not.toHaveBeenCalled();
    });

    it('2. delete dokumen pada kelas lain (1B) oleh guru 1A ditolak dengan 403', async () => {
      const payload = {
        action: 'delete',
        id: 'DOC_001',
        classId: '1B',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postDocuments(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(body.error).toContain('Akses ditolak');
      expect(dalRemove).not.toHaveBeenCalled();
    });

    it('3. save dokumen pada kelas 1A oleh operator berhasil disimpan', async () => {
      vi.mocked(requireAuth).mockResolvedValueOnce({
        session: {
          uid: 'OPERATOR_UID',
          name: 'Operator Sekolah',
          email: 'operator@sekolah.id',
          role: 'operator',
          assignedClass: '1A',
        },
      });
      const payload = {
        action: 'save',
        document: {
          ID_dokumen: 'DOC_001',
          Nama: 'Modul Matematika',
          Kategori: 'Modul Ajar',
          Deskripsi: 'Modul ajar kelas 1A',
          url_file: 'https://res.cloudinary.com/simni/raw/upload/v1/modul.pdf',
          public_id: 'simni/doc_001',
          bytes: 51200,
        },
        classId: '1A',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postDocuments(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(dalSet).toHaveBeenCalledWith('Dokumen/DOC_001', payload.document, '1A', '2026-2027');
    });

    it('4. delete dokumen pada kelas 1A oleh operator berhasil dihapus', async () => {
      vi.mocked(requireAuth).mockResolvedValueOnce({
        session: {
          uid: 'OPERATOR_UID',
          name: 'Operator Sekolah',
          email: 'operator@sekolah.id',
          role: 'operator',
          assignedClass: '1A',
        },
      });
      const payload = {
        action: 'delete',
        id: 'DOC_001',
        classId: '1A',
        academicYear: '2026-2027',
      };

      const req = new NextRequest('http://localhost:3000/api/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const res = await postDocuments(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(dalRemove).toHaveBeenCalledWith('Dokumen/DOC_001', '1A', '2026-2027');
    });
  });
});
