import { describe, it, expect, vi, beforeEach } from 'vitest';
import { dbSet, dbRemove, dbUpdate } from '@/lib/firebase/repository';
import { mutationQueue } from '@/lib/sync/mutation-queue';
import { Student } from '@/types/student';
import { LearningObjective } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Note } from '@/types/note';
import { SchoolSettings } from '@/types/settings';
import { DocumentAsset } from '@/types/document';

describe('Repository to Backend Mapping (tests/sync/repository-mapping.test.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('dbSet endpoint mapping', () => {
    it('1. Siswa: memetakan ke /api/students POST', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const studentData: Student = {
        ID_Siswa: 'SISWA_001',
        NISN: '0011223344',
        'Nama Lengkap': 'Ahmad Fauzi',
        Kelas: '1A'
      };

      const res = await dbSet('Siswa/0011223344', studentData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/students', 'POST', {
        student: studentData,
        academicYear: '2026-2027'
      });
    });

    it('2. Mapel_TP: memetakan ke /api/grades POST save_objective', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const tpData: LearningObjective = {
        ID_mapel: 'TP_MAT_01',
        mapel: 'Matematika',
        kode_tp: 'TP1',
        deskripsi: 'Memahami bilangan cacah',
        semester: '1'
      };

      const res = await dbSet('Mapel_TP/TP_MAT_01', tpData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/grades', 'POST', {
        action: 'save_objective',
        objective: tpData,
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('3. Jurnal: memetakan ke /api/journal POST save_entry', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const journalData: JournalEntry = {
        Tanggal: '2026-10-06',
        Jam_Ke: '1',
        Mapel: 'Matematika',
        Materi: 'Penjumlahan Bilangan',
        Keterangan: 'Refleksi pembelajaran lancar',
        Kelas: '1A'
      };

      const res = await dbSet('Jurnal/JUR_01', journalData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/journal', 'POST', {
        action: 'save_entry',
        entry: journalData,
        academicYear: '2026-2027'
      });
    });

    it('4. Jadwal: memetakan ke /api/journal POST save_slot', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const slotData: ScheduleSlot = {
        Hari: 'Senin',
        Jam_Ke: '1',
        Mapel: 'Matematika',
        Kelas: '1A'
      };

      const res = await dbSet('Jadwal/SLOT_01', slotData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/journal', 'POST', {
        action: 'save_slot',
        key: 'SLOT_01',
        slot: slotData,
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('5. Catatan: memetakan ke /api/notes POST save_note', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const noteData: Note = {
        Tanggal: '2026-10-06',
        NISN: '0011223344',
        'Nama Lengkap': 'Ahmad Fauzi',
        Catatan: 'Perlu bimbingan berhitung',
        Kelas: '1A'
      };

      const res = await dbSet('Catatan/NOTE_01', noteData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/notes', 'POST', {
        action: 'save_note',
        note: noteData,
        academicYear: '2026-2027'
      });
    });

    it('6. Pengaturan/Identitas: memetakan ke /api/settings POST', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const identData: SchoolSettings = {
        nama_aplikasi: 'SIMNI PRO',
        tahun_pelajaran: '2026-2027',
        nama_yayasan: 'Yayasan Pendidikan',
        nama_sekolah: 'SD Negeri Percobaan',
        status_akreditasi: 'A',
        kota: 'Jakarta',
        nomor_izin: '421.2/123-DISDIK'
      };

      const res = await dbSet('Pengaturan/Identitas', identData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/settings', 'POST', {
        settings: identData,
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('7. Dokumen: memetakan ke /api/documents POST save', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const docData: DocumentAsset = {
        ID_dokumen: 'DOC_MODUL_01',
        Nama: 'Modul Matematika Bab 1',
        Kategori: 'Modul Ajar',
        Deskripsi: 'Modul ajar matematika semester ganjil',
        url_file: 'https://res.cloudinary.com/simni/raw/upload/v1/modul.pdf',
        public_id: 'simni/documents/modul_bab1',
        bytes: 102400
      };

      const res = await dbSet('Dokumen/DOC_MODUL_01', docData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/documents', 'POST', {
        action: 'save',
        document: docData,
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('8. Path tak dikenal pada dbSet mengembalikan success: false', async () => {
      const res = await dbSet('KoleksiAsing/123', { test: true }, '1A', '2026-2027');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Operasi tulis tidak didukung');
    });

    it('9. dbSet menangani status pending dari antrean offline', async () => {
      vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'pending' });
      const noteData: Note = {
        Tanggal: '2026-10-06',
        NISN: '0011223344',
        'Nama Lengkap': 'Ahmad Fauzi',
        Catatan: 'Catatan offline',
        Kelas: '1A'
      };

      const res = await dbSet('Catatan/NOTE_OFFLINE', noteData, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(res.pending).toBe(true);
    });
  });

  describe('dbRemove endpoint mapping', () => {
    it('1. Siswa: memetakan ke /api/students DELETE', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const res = await dbRemove('Siswa/0011223344', '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/students', 'DELETE', {
        nisn: '0011223344',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('2. Mapel_TP: memetakan ke /api/grades POST delete_objective', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const res = await dbRemove('Mapel_TP/TP_MAT_01', '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/grades', 'POST', {
        action: 'delete_objective',
        tpId: 'TP_MAT_01',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('3. Jurnal: memetakan ke /api/journal POST delete_entry', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const res = await dbRemove('Jurnal/JUR_01', '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/journal', 'POST', {
        action: 'delete_entry',
        id: 'JUR_01',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('4. Catatan: memetakan ke /api/notes POST delete_note', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const res = await dbRemove('Catatan/NOTE_01', '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/notes', 'POST', {
        action: 'delete_note',
        noteKey: 'NOTE_01',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('5. Dokumen: memetakan ke /api/documents POST delete', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const res = await dbRemove('Dokumen/DOC_01', '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/documents', 'POST', {
        action: 'delete',
        id: 'DOC_01',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('6. Path tak dikenal pada dbRemove mengembalikan success: false', async () => {
      const res = await dbRemove('KoleksiAsing/123', '1A', '2026-2027');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Operasi tulis tidak didukung');
    });
  });

  describe('dbUpdate endpoint mapping', () => {
    it('1. Presensi/*: memetakan ke /api/attendance POST dalam chunk maks 200', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const updates: Record<string, unknown> = {
        'Presensi/2026-10-06_0011223344': {
          Tanggal: '2026-10-06',
          NISN: '0011223344',
          'Nama Lengkap': 'Ahmad Fauzi',
          Status: 'Hadir',
          Kelas: '1A'
        }
      };

      const res = await dbUpdate(updates, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/attendance', 'POST', {
        classId: '1A',
        academicYear: '2026-2027',
        records: [updates['Presensi/2026-10-06_0011223344']]
      });
    });

    it('2. Nilai_TP/*: memetakan ke /api/grades POST batch_grades dalam chunk maks 500', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const updates: Record<string, unknown> = {
        'Nilai_TP/0011223344_TP_01': {
          NISN: '0011223344',
          learningObjectiveId: 'TP_01',
          nilai: 85,
          mapel: 'Matematika',
          Kelas: '1A',
          'Nama Lengkap': 'Ahmad Fauzi'
        }
      };

      const res = await dbUpdate(updates, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/grades', 'POST', {
        action: 'batch_grades',
        grades: [updates['Nilai_TP/0011223344_TP_01']],
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('3. Siswa/* dengan nilai null: memetakan ke DELETE per NISN', async () => {
      const submitSpy = vi.spyOn(mutationQueue, 'submit').mockResolvedValue({ status: 'saved' });
      const updates: Record<string, unknown> = {
        'Siswa/0011223344': null,
        'Siswa/0011223355': null
      };

      const res = await dbUpdate(updates, '1A', '2026-2027');
      expect(res.success).toBe(true);
      expect(submitSpy).toHaveBeenCalledWith('/api/students', 'DELETE', {
        nisn: '0011223344',
        classId: '1A',
        academicYear: '2026-2027'
      });
      expect(submitSpy).toHaveBeenCalledWith('/api/students', 'DELETE', {
        nisn: '0011223355',
        classId: '1A',
        academicYear: '2026-2027'
      });
    });

    it('4. Path koleksi tak dikenal pada dbUpdate mengembalikan success: false', async () => {
      const updates: Record<string, unknown> = {
        'KoleksiAsing/123': { data: 'test' }
      };

      const res = await dbUpdate(updates, '1A', '2026-2027');
      expect(res.success).toBe(false);
      expect(res.error).toContain('Operasi update tidak didukung');
    });
  });
});
