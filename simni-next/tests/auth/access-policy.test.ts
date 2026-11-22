import { describe, it, expect } from 'vitest';
import {
  canReadClass,
  canWriteClass,
  isRouteAllowed,
  canChangeClass
} from '@/lib/auth/access-policy';
import { UserSession } from '@/types/auth';

describe('Access Policy & Permission Matrix (access-policy.ts)', () => {
  const superuser: UserSession = {
    uid: 'USR_ADMIN_01',
    name: 'Kepala Sekolah',
    email: 'admin@sekolah.id',
    role: 'superuser',
    assignedClass: '3A',
  };

  const guruKelas1A: UserSession = {
    uid: 'USR_GURU_1A',
    name: 'Wali Kelas 1A',
    email: 'wali1a@sekolah.id',
    role: 'guru_kelas',
    assignedClass: '1A',
  };

  const guruMapelPJOK: UserSession = {
    uid: 'USR_GURU_PJOK',
    name: 'Guru PJOK',
    email: 'pjok@sekolah.id',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'PJOK',
  };

  describe('canReadClass Matrix', () => {
    it('1. Superuser berwenang membaca seluruh kelas (1A - 6B)', () => {
      const classes = ['1A', '1B', '2A', '3A', '4B', '5A', '6B'];
      classes.forEach((cls) => {
        expect(canReadClass(superuser, cls)).toBe(true);
      });
    });

    it('2. Guru Mapel berwenang membaca seluruh kelas (lintas rombel)', () => {
      const classes = ['1A', '1B', '2A', '3A', '4B', '5A', '6B'];
      classes.forEach((cls) => {
        expect(canReadClass(guruMapelPJOK, cls)).toBe(true);
      });
    });

    it('3. Guru Kelas hanya boleh membaca kelas yang ditugaskan (assignedClass)', () => {
      expect(canReadClass(guruKelas1A, '1A')).toBe(true);
      expect(canReadClass(guruKelas1A, '1B')).toBe(false);
      expect(canReadClass(guruKelas1A, '2A')).toBe(false);
      expect(canReadClass(guruKelas1A, '3A')).toBe(false);
      expect(canReadClass(guruKelas1A, '6B')).toBe(false);
    });

    it('4. Null atau undefined session harus ditolak membaca (fail closed)', () => {
      expect(canReadClass(null, '1A')).toBe(false);
      expect(canReadClass(undefined, '1A')).toBe(false);
      expect(canReadClass(superuser, '')).toBe(false);
    });
  });

  describe('canWriteClass Matrix', () => {
    it('5. Superuser berwenang menulis/memutasi data pada seluruh kelas dan kategori', () => {
      expect(canWriteClass(superuser, '1A', { category: 'students' })).toBe(true);
      expect(canWriteClass(superuser, '2B', { category: 'grades' })).toBe(true);
      expect(canWriteClass(superuser, '3A', { category: 'settings' })).toBe(true);
      expect(canWriteClass(superuser, '6B', { category: 'notes' })).toBe(true);
    });

    it('6. Guru Kelas hanya berwenang menulis pada kelas yang ditugaskan (kecuali dokumen)', () => {
      expect(canWriteClass(guruKelas1A, '1A', { category: 'students' })).toBe(true);
      expect(canWriteClass(guruKelas1A, '1A', { category: 'grades' })).toBe(true);
      expect(canWriteClass(guruKelas1A, '1A', { category: 'attendance' })).toBe(true);
      expect(canWriteClass(guruKelas1A, '1A', { category: 'documents' })).toBe(false);

      // Kelas lain ditolak
      expect(canWriteClass(guruKelas1A, '1B', { category: 'students' })).toBe(false);
      expect(canWriteClass(guruKelas1A, '2A', { category: 'grades' })).toBe(false);
    });

    it('7. Guru Mapel DILARANG memutasi data siswa, catatan, LPS, dan pengaturan kelas', () => {
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'students' })).toBe(false);
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'notes' })).toBe(false);
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'lps' })).toBe(false);
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'settings' })).toBe(false);
    });

    it('8. Guru Mapel hanya boleh menginput nilai untuk mapel yang diampunya', () => {
      // Menginput nilai mapel PJOK diizinkan
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'grades', subject: 'PJOK' })).toBe(true);
      expect(canWriteClass(guruMapelPJOK, '2B', { category: 'grades', subject: 'PJOK' })).toBe(true);

      // Menginput nilai mapel Matematika atau PAI ditolak
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'grades', subject: 'Matematika' })).toBe(false);
      expect(canWriteClass(guruMapelPJOK, '1A', { category: 'grades', subject: 'PAI' })).toBe(false);
    });
  });

  describe('isRouteAllowed & canChangeClass', () => {
    it('9. Superuser dapat mengakses seluruh menu manajemen sistem', () => {
      expect(isRouteAllowed('superuser', '/dashboard')).toBe(true);
      expect(isRouteAllowed('superuser', '/student-management')).toBe(true);
      expect(isRouteAllowed('superuser', '/accounts')).toBe(true);
      expect(isRouteAllowed('superuser', '/settings')).toBe(true);
      expect(isRouteAllowed('superuser', '/gadm')).toBe(true);
    });

    it('10. Guru Kelas tidak boleh mengakses rute akun dan kelulusan/mutasi siswa', () => {
      expect(isRouteAllowed('guru_kelas', '/dashboard')).toBe(true);
      expect(isRouteAllowed('guru_kelas', '/students/manage')).toBe(true);
      expect(isRouteAllowed('guru_kelas', '/student-management')).toBe(false);
      expect(isRouteAllowed('guru_kelas', '/accounts')).toBe(false);
      expect(isRouteAllowed('guru_kelas', '/gadm')).toBe(false);
    });

    it('11. Guru Mapel dibatasi dari pengelolaan siswa dan administrasi', () => {
      expect(isRouteAllowed('guru_mapel', '/dashboard')).toBe(true);
      expect(isRouteAllowed('guru_mapel', '/grades')).toBe(true);
      expect(isRouteAllowed('guru_mapel', '/students/manage')).toBe(false);
      expect(isRouteAllowed('guru_mapel', '/student-management')).toBe(false);
      expect(isRouteAllowed('guru_mapel', '/accounts')).toBe(false);
      expect(isRouteAllowed('guru_mapel', '/notes')).toBe(false);
      expect(isRouteAllowed('guru_mapel', '/lps')).toBe(false);
    });

    it('12. Guru Mapel, Kepala Sekolah, dan Operator memiliki hak mengganti filter kelas di header navigasi', () => {
      expect(canChangeClass('guru_mapel')).toBe(true);
      expect(canChangeClass('kepala_sekolah')).toBe(true);
      expect(canChangeClass('operator')).toBe(true);
      expect(canChangeClass('guru_kelas')).toBe(false);
      expect(canChangeClass('superuser')).toBe(false);
    });

    it('13. Isolasi Jenjang Guru Mapel (1-3 vs 4-6) berjalan ketat pada canReadClass dan canWriteClass', () => {
      const pjok123: UserSession = {
        uid: 'USR_PJOK_1',
        name: 'Guru PJOK 1-3',
        email: 'pjok1@sekolah.id',
        role: 'guru_mapel',
        assignedClass: '1A',
        subject: 'PJOK',
        assignedGradeLevel: '1-3'
      };
      const pai456: UserSession = {
        uid: 'USR_PAI_2',
        name: 'Guru PAI 4-6',
        email: 'pai2@sekolah.id',
        role: 'guru_mapel',
        assignedClass: '4A',
        subject: 'PAI',
        assignedGradeLevel: '4-6'
      };

      expect(canReadClass(pjok123, '1A')).toBe(true);
      expect(canReadClass(pjok123, '3B')).toBe(true);
      expect(canReadClass(pjok123, '4A')).toBe(false);
      expect(canWriteClass(pjok123, '2A', { category: 'grades', subject: 'PJOK' })).toBe(true);
      expect(canWriteClass(pjok123, '4A', { category: 'grades', subject: 'PJOK' })).toBe(false);

      expect(canReadClass(pai456, '4A')).toBe(true);
      expect(canReadClass(pai456, '6B')).toBe(true);
      expect(canReadClass(pai456, '3B')).toBe(false);
      expect(canWriteClass(pai456, '5A', { category: 'grades', subject: 'Pendidikan Agama Islam' })).toBe(true);
      expect(canWriteClass(pai456, '2A', { category: 'grades', subject: 'Pendidikan Agama Islam' })).toBe(false);
    });

    it('14. Kepala Sekolah dapat membaca semua kelas (supervisi) tetapi dilarang mengubah nilai harian', () => {
      const kepsek: UserSession = {
        uid: 'USR_KEPSEK',
        name: 'Kepala Sekolah',
        email: 'kepsek@sekolah.id',
        role: 'kepala_sekolah',
        assignedClass: '1A',
        assignedGradeLevel: 'all'
      };
      expect(canReadClass(kepsek, '1A')).toBe(true);
      expect(canReadClass(kepsek, '6B')).toBe(true);
      expect(canWriteClass(kepsek, '1A', { category: 'grades', subject: 'Matematika' })).toBe(false);
      expect(canWriteClass(kepsek, '1A', { category: 'students' })).toBe(false);
    });

    it('15. Operator Sekolah dapat mengelola siswa & pengaturan, tetapi dilarang mengubah nilai & catatan wali', () => {
      const operator: UserSession = {
        uid: 'USR_OPERATOR',
        name: 'Operator TU',
        email: 'operator@sekolah.id',
        role: 'operator',
        assignedClass: '1A',
        assignedGradeLevel: 'all'
      };
      expect(canReadClass(operator, '1A')).toBe(true);
      expect(canReadClass(operator, '6B')).toBe(true);
      expect(canWriteClass(operator, '1A', { category: 'students' })).toBe(true);
      expect(canWriteClass(operator, '5B', { category: 'settings' })).toBe(true);
      expect(canWriteClass(operator, '1A', { category: 'grades', subject: 'PJOK' })).toBe(false);
      expect(canWriteClass(operator, '1A', { category: 'notes' })).toBe(false);
    });
  });
});
