import { Role, UserRole, UserSession, ClassId, SpecialistSubject } from '@/types/auth';
import { StudentPromotionProposal } from '@/types/student';

// Matriks Hak Akses Rute Menu SIMNI PRO (Aturan Mutlak 5 Peran)
export const MENU_PERMISSIONS: Record<UserRole, string[]> = {
  superuser: [
    '/dashboard',
    '/students',
    '/students/manage',
    '/student-management',
    '/attendance',
    '/grades',
    '/journal',
    '/notes',
    '/btq',
    '/lps',
    '/documents',
    '/gadm',
    '/accounts',
    '/settings'
  ],
  kepala_sekolah: [
    '/dashboard',
    '/students',
    '/students/manage',
    '/attendance',
    '/grades',
    '/journal',
    '/notes',
    '/btq',
    '/lps',
    '/documents',
    '/gadm',
    '/settings'
  ],
  operator: [
    '/dashboard',
    '/students',
    '/students/manage',
    '/student-management',
    '/documents',
    '/gadm',
    '/accounts',
    '/settings'
  ],
  guru_kelas: [
    '/dashboard',
    '/students',
    '/students/manage',
    '/attendance',
    '/grades',
    '/journal',
    '/notes',
    '/btq',
    '/lps',
    '/settings'
  ],
  guru_mapel: [
    '/dashboard',
    '/students',
    '/attendance',
    '/grades',
    '/journal',
    '/btq',
    '/settings'
  ]
};

// Cek apakah rute diizinkan untuk peran pengguna
export function isRouteAllowed(role: UserRole, pathname: string): boolean {
  if (['/login', '/register', '/forgot-password', '/favicon.ico'].some((p) => pathname.startsWith(p)) || pathname === '/') {
    return true;
  }

  // Khusus /student-management: Superuser dan Operator
  if (pathname === '/student-management' || pathname.startsWith('/student-management/')) {
    return role === 'superuser' || role === 'operator';
  }

  // Khusus /students/manage: Superuser, Kepala Sekolah, Operator, dan Guru Kelas
  if (pathname === '/students/manage' || pathname.startsWith('/students/manage/')) {
    return role === 'superuser' || role === 'kepala_sekolah' || role === 'operator' || role === 'guru_kelas';
  }

  // Khusus /accounts: Superuser dan Operator
  if (pathname === '/accounts' || pathname.startsWith('/accounts/')) {
    return role === 'superuser' || role === 'operator';
  }

  const allowed = MENU_PERMISSIONS[role] || [];
  // Normalize pathname: match root or route prefix
  return allowed.some((r) => pathname === r || pathname.startsWith(r + '/'));
}

// Cek apakah peran diizinkan berganti kelas di header
// Aturan: Guru Mapel, Kepala Sekolah, dan Operator memiliki hak mengganti filter kelas di header navigasi
export function canChangeClass(role: UserRole): boolean {
  return role === 'guru_mapel' || role === 'kepala_sekolah' || role === 'operator';
}

export interface WriteContext {
  subject?: string;
  category?: 'grades' | 'journal' | 'attendance' | 'students' | 'notes' | 'lps' | 'settings' | 'documents';
}

/**
 * Cek apakah pengguna berwenang MEMBACA data kelas target.
 * - Superuser, Kepala Sekolah, Operator: Semua kelas.
 * - Guru Kelas: Hanya kelas yang ditugaskan.
 * - Guru Mapel: Hanya kelas yang sesuai dengan assignedGradeLevel ('1-3', '4-6', atau 'all').
 */
export function canReadClass(session: UserSession | null | undefined, targetClassId: string): boolean {
  if (!session || !targetClassId) return false;
  if (session.role === 'superuser' || session.role === 'kepala_sekolah' || session.role === 'operator') return true;
  
  if (session.role === 'guru_kelas') {
    return session.assignedClass === targetClassId;
  }

  if (session.role === 'guru_mapel') {
    if (session.assignedGradeLevel === '1-3') {
      return ['1A', '1B', '2A', '2B', '3A', '3B', 'PJOK', 'PAI'].includes(targetClassId as ClassId);
    }
    if (session.assignedGradeLevel === '4-6') {
      return ['4A', '4B', '5A', '5B', '6A', '6B', 'PJOK', 'PAI'].includes(targetClassId as ClassId);
    }
    return true; // 'all' or default
  }

  return false;
}

/**
 * Cek apakah pengguna berwenang MENULIS/MEMUTASI data kelas target.
 * - Superuser: Seluruh kelas.
 * - Kepala Sekolah: DILOCK dari mutasi nilai, presensi, jurnal, dan data siswa harian.
 * - Operator: Hanya boleh menulis data siswa, pengaturan, dokumen. DILOCK dari nilai, presensi, jurnal, catatan.
 * - Guru Kelas: Hanya kelas yang ditugaskan (assignedClass).
 * - Guru Mapel: Hanya boleh menulis nilai/TP (dengan mapel == session.subject) & presensi/jurnal di jenjangnya.
 */
export function canWriteClass(
  session: UserSession | null | undefined,
  targetClassId: string,
  ctx?: WriteContext
): boolean {
  if (!session || !targetClassId) return false;
  if (session.role === 'superuser') return true;

  if (session.role === 'kepala_sekolah') {
    // Kepala sekolah read-only untuk data operasional harian
    return false;
  }

  if (session.role === 'operator') {
    // Operator hanya boleh menulis siswa, pengaturan, dokumen
    if (ctx?.category === 'grades' || ctx?.category === 'journal' || ctx?.category === 'notes' || ctx?.category === 'attendance') {
      return false;
    }
    if (ctx?.category === 'students' || ctx?.category === 'settings' || ctx?.category === 'documents') {
      return true;
    }
    return false;
  }

  if (session.role === 'guru_kelas') {
    return session.assignedClass === targetClassId;
  }

  if (session.role === 'guru_mapel') {
    // Cek kecocokan jenjang
    if (session.assignedGradeLevel === '1-3' && !['1A', '1B', '2A', '2B', '3A', '3B', 'PJOK', 'PAI'].includes(targetClassId as ClassId)) {
      return false;
    }
    if (session.assignedGradeLevel === '4-6' && !['4A', '4B', '5A', '5B', '6A', '6B', 'PJOK', 'PAI'].includes(targetClassId as ClassId)) {
      return false;
    }

    // Guru Mapel dilarang keras menulis siswa, catatan, lps, pengaturan, dokumen
    if (ctx?.category && ['students', 'notes', 'lps', 'settings', 'documents'].includes(ctx.category)) {
      return false;
    }

    // Nilai / TP wajib memeriksa kecocokan mata pelajaran
    if (ctx?.category === 'grades' || ctx?.subject) {
      if (!ctx.subject || !session.subject) return false;
      const reqSubj = ctx.subject.trim().toLowerCase();
      const userSubj = session.subject.trim().toLowerCase();
      if (userSubj === 'pai' && (reqSubj === 'pai' || reqSubj === 'pendidikan agama islam')) {
        return true;
      }
      return reqSubj === userSubj;
    }

    // Presensi dan jurnal diizinkan untuk guru mapel
    if (ctx?.category === 'journal' || ctx?.category === 'attendance') {
      return true;
    }

    // Fail-closed untuk aksi tanpa konteks terverifikasi
    return false;
  }

  return false;
}

// Helper kompatibilitas: memetakan ke canReadClass
export function canAccessClass(session: UserSession | null | undefined, targetClassId: ClassId): boolean {
  return canReadClass(session, targetClassId);
}

// Preset Akun untuk Pengujian Cepat & Demonstrasi Role
export const DEFAULT_USER_SESSION: UserSession = {
  uid: 'USR_001',
  name: 'Unggaran, S.Pd.',
  email: 'unggaran.sditbm@gmail.com',
  role: 'superuser',
  assignedClass: '3A'
};

export const PRESET_ACCOUNTS: UserSession[] = [
  {
    uid: 'USR_001',
    name: 'Unggaran, S.Pd.',
    email: 'unggaran.sditbm@gmail.com',
    role: 'superuser',
    assignedClass: '3A'
  },
  {
    uid: 'USR_KEPSEK',
    name: 'Dra. Hj. Nurhayati, M.Pd.',
    email: 'nurhayati.kepsek@sditbm.sch.id',
    role: 'kepala_sekolah',
    assignedClass: '3A'
  },
  {
    uid: 'USR_OPERATOR',
    name: 'Rizky Pratama, S.Kom.',
    email: 'rizky.operator@sditbm.sch.id',
    role: 'operator',
    assignedClass: '3A'
  },
  {
    uid: 'USR_003',
    name: 'Ahmad Fauzi, S.Pd.',
    email: 'ahmad.fauzi@guru.sch.id',
    role: 'guru_kelas',
    assignedClass: '1A'
  },
  {
    uid: 'USR_006',
    name: 'Dewi Lestari, S.Pd.',
    email: 'dewi.lestari@guru.sch.id',
    role: 'guru_kelas',
    assignedClass: '2B'
  },
  {
    uid: 'USR_PJOK_1',
    name: 'Anur Auliya, S.Pd. (PJOK 1-3)',
    email: 'anur.auliya01@gmail.com',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'PJOK',
    assignedGradeLevel: '1-3'
  },
  {
    uid: 'USR_PJOK_2',
    name: 'Bambang Irawan, S.Pd. (PJOK 4-6)',
    email: 'bambang.pjok@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '4A',
    subject: 'PJOK',
    assignedGradeLevel: '4-6'
  },
  {
    uid: 'USR_PAI_1',
    name: 'Ustadz Mansyur, S.Pd.I. (PAI 1-3)',
    email: 'mansyur.pai@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'PAI',
    assignedGradeLevel: '1-3'
  },
  {
    uid: 'USR_PAI_2',
    name: 'Ustadzah Fatimah, M.Pd.I. (PAI 4-6)',
    email: 'fatimah.pai@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '4A',
    subject: 'PAI',
    assignedGradeLevel: '4-6'
  },
  {
    uid: 'USR_004',
    name: 'Rahmat Hidayat, S.Kom.',
    email: 'rahmat.komputer@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'Komputer',
    assignedGradeLevel: 'all'
  },
  {
    uid: 'USR_007',
    name: 'Siti Aminah, S.Pd.',
    email: 'siti.inggris@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'Bahasa Inggris',
    assignedGradeLevel: 'all'
  },
  {
    uid: 'USR_008',
    name: 'Ustadz Zulkifli, Lc.',
    email: 'zulkifli.arab@guru.sch.id',
    role: 'guru_mapel',
    assignedClass: '1A',
    subject: 'Bahasa Arab',
    assignedGradeLevel: 'all'
  }
];

export const SPECIALIST_SUBJECTS: SpecialistSubject[] = ['PJOK', 'PAI', 'Komputer', 'Bahasa Inggris', 'Bahasa Arab'];

export function getStoredAccounts(): UserSession[] {
  if (typeof window === 'undefined') return PRESET_ACCOUNTS;
  try {
    const raw = localStorage.getItem('simni_accounts');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    // fallback
  }
  return PRESET_ACCOUNTS;
}

export function saveStoredAccounts(accounts: UserSession[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('simni_accounts', JSON.stringify(accounts));
  } catch (e) {
    console.error('Failed to save accounts to localStorage', e);
  }
}

export function canManageStudents(role: UserRole): boolean {
  return role === 'superuser' || role === 'operator' || role === 'guru_kelas';
}

export const INITIAL_PROPOSALS: StudentPromotionProposal[] = [
  {
    id: 'PROP_INIT_1B',
    fromClass: '1B',
    submittedBy: 'Ahmad Fauzi, S.Pd.',
    submittedByUid: 'USR_003',
    sourceAcademicYear: '2026-2027',
    targetAcademicYear: '2027-2028',
    status: 'pending',
    submittedAt: '2026-09-30T10:00:00.000Z',
    notes: 'Pemilahan rombel siswa 1B naik ke kelas 2: sebagian ke paralel 2A, sebagian tetap di 2B.',
    students: [
      { nisn: '0123456781', namaLengkap: 'Ahmad Fauzan Pratama', currentClass: '1B', targetClass: '2A', keterangan: 'Pindah ke paralel 2A' },
      { nisn: '0123456782', namaLengkap: 'Aisyah Putri Azzahra', currentClass: '1B', targetClass: '2B', keterangan: 'Tetap paralel B (2B)' },
      { nisn: '0123456783', namaLengkap: 'Bilal Al-Ghifari', currentClass: '1B', targetClass: '2A', keterangan: 'Pindah ke paralel 2A' },
      { nisn: '0123456784', namaLengkap: 'Fathimah Nurul Izzah', currentClass: '1B', targetClass: '2B', keterangan: 'Tetap paralel B (2B)' },
      { nisn: '0123456785', namaLengkap: 'Muhammad Rayhan Pratama', currentClass: '1B', targetClass: '2B', keterangan: 'Tetap paralel B (2B)' }
    ]
  }
];

export function getStoredProposals(): StudentPromotionProposal[] {
  if (typeof window === 'undefined') return INITIAL_PROPOSALS;
  try {
    const raw = localStorage.getItem('simni_student_proposals');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    // fallback
  }
  return INITIAL_PROPOSALS;
}

export function saveStoredProposals(proposals: StudentPromotionProposal[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('simni_student_proposals', JSON.stringify(proposals));
  } catch (e) {
    console.error('Failed to save proposals to localStorage', e);
  }
}

export const INITIAL_ALUMNI: import('@/types/student').AlumniRecord[] = [
  {
    id: 'ALUMNI_2025_001',
    nisn: '0098765431',
    namaLengkap: 'Zaidan Al-Farisi',
    kelasTerakhir: '6A',
    tahunLulus: '2025-2026',
    tanggalLulus: '2026-06-20',
    diprosesOleh: 'Superuser (Budi Santoso, S.Pd.)',
    keterangan: 'Lulus angkatan 2025/2026 dengan predikat memuaskan'
  },
  {
    id: 'ALUMNI_2025_002',
    nisn: '0098765432',
    namaLengkap: 'Khadijah Al-Kubro',
    kelasTerakhir: '6B',
    tahunLulus: '2025-2026',
    tanggalLulus: '2026-06-20',
    diprosesOleh: 'Superuser (Budi Santoso, S.Pd.)',
    keterangan: 'Lulus angkatan 2025/2026'
  }
];

export function getStoredAlumni(): import('@/types/student').AlumniRecord[] {
  if (typeof window === 'undefined') return INITIAL_ALUMNI;
  try {
    const raw = localStorage.getItem('simni_alumni_records');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return INITIAL_ALUMNI;
}

export function saveStoredAlumni(alumni: import('@/types/student').AlumniRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('simni_alumni_records', JSON.stringify(alumni));
  } catch (e) {
    console.error('Failed to save alumni to localStorage', e);
  }
}

export const INITIAL_MUTATIONS: import('@/types/student').StudentMutationRecord[] = [
  {
    id: 'MUT_001',
    nisn: '0112233445',
    namaLengkap: 'Muhammad Yusuf Al-Banna',
    kelasAsal: '3A',
    tahunAjaran: '2026-2027',
    alasan: 'Pindah domisili mengikuti tugas orang tua ke luar kota',
    sekolahTujuan: 'SDIT Luqman Al-Hakim Surabaya',
    tanggalMutasi: '2026-08-15',
    dicatatOleh: 'Superuser (Budi Santoso, S.Pd.)',
    tipe: 'mutasi_keluar'
  }
];

export function getStoredMutations(): import('@/types/student').StudentMutationRecord[] {
  if (typeof window === 'undefined') return INITIAL_MUTATIONS;
  try {
    const raw = localStorage.getItem('simni_mutation_records');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return INITIAL_MUTATIONS;
}

export function saveStoredMutations(mutations: import('@/types/student').StudentMutationRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('simni_mutation_records', JSON.stringify(mutations));
  } catch (e) {
    console.error('Failed to save mutations to localStorage', e);
  }
}

// Helper kompatibilitas lama
const ROLE_PERMISSIONS: Record<Role, string[]> = {
  superuser: [
    'dashboard', 'students', 'attendance', 'grades', 
    'journal', 'notes', 'documents', 'gadm', 'lps', 
    'btq', 'settings', 'accounts', 'backup', 'archive', 'reset'
  ],
  vip: [
    'dashboard', 'attendance', 'grades', 'journal', 'notes', 'lps'
  ],
  teacher: [
    'dashboard', 'students', 'attendance', 'grades', 
    'journal', 'notes', 'documents', 'gadm', 'lps', 
    'btq', 'settings', 'backup'
  ]
};

export function hasFeature(role: Role, feature: string): boolean {
  return ROLE_PERMISSIONS[role]?.includes(feature) ?? false;
}

export function allowedSubjectForRole(role: Role, subject: string): boolean {
  if (role === 'vip') {
    return subject.toUpperCase() === 'PJOK';
  }
  return true;
}
