import { create } from 'zustand';
import { ClassId, UserSession, SpecialistSubject, SpecialistGradeLevel } from '@/types/auth';
import { 
  DEFAULT_USER_SESSION, canChangeClass, PRESET_ACCOUNTS, 
  getStoredAccounts, saveStoredAccounts,
  INITIAL_PROPOSALS, getStoredProposals, saveStoredProposals,
  INITIAL_ALUMNI, getStoredAlumni, saveStoredAlumni,
  INITIAL_MUTATIONS, getStoredMutations, saveStoredMutations
} from '@/lib/auth/access-policy';
import { getAllowedClassesForSpecialist } from '@/lib/auth/workspace-registry';
import { Student, StudentPromotionProposal, AlumniRecord, StudentMutationRecord } from '@/types/student';
import { AttendanceRecord } from '@/types/attendance';
import { LearningObjective, Grade } from '@/types/grade';
import { JournalEntry, ScheduleSlot } from '@/types/journal';
import { Note } from '@/types/note';
import { DocumentAsset } from '@/types/document';
import { LPSTemplate, LPSReport } from '@/types/lps';
import { SchoolSettings } from '@/types/settings';
import { mutationQueue } from '@/lib/sync/mutation-queue';

function resolveSafeActiveKelas(user: UserSession, currentActiveKelas: ClassId): ClassId {
  if (!canChangeClass(user.role)) {
    return user.assignedClass;
  }
  if (user.role === 'guru_mapel') {
    const allowed = getAllowedClassesForSpecialist(user.assignedGradeLevel);
    if (!allowed.includes(currentActiveKelas)) {
      return allowed[0] || user.assignedClass;
    }
  }
  return currentActiveKelas;
}

export interface AppState {
  // Academic & Operational Collections
  pengaturan: SchoolSettings;
  students: Record<string, Student>;
  presensi: Record<string, AttendanceRecord>;
  mapelTP: Record<string, LearningObjective>;
  nilaiTP: Record<string, Grade>;
  catatan: Record<string, Note>;
  jurnal: Record<string, JournalEntry>;
  jadwal: Record<string, ScheduleSlot>;
  dokumen: Record<string, DocumentAsset>;
  lpsTemplates: Record<string, LPSTemplate>;
  lpsReports: Record<string, LPSReport>;

  // Session Context
  activeKelas: ClassId;
  academicYear: string;

  currentUser: UserSession;
  accounts: UserSession[];
  proposals: StudentPromotionProposal[];
  alumni: AlumniRecord[];
  mutations: StudentMutationRecord[];

  // Actions
  setCurrentUser: (user: UserSession) => void;
  initSessionFromStorage: () => void;
  setActiveKelas: (kelas: ClassId) => void;
  setAcademicYear: (year: string) => void;
  setAccounts: (accounts: UserSession[]) => void;
  updateUserAssignment: (
    uid: string,
    assignedClass: ClassId,
    subject?: SpecialistSubject,
    assignedGradeLevel?: SpecialistGradeLevel
  ) => void;
  resetAccountsToDefault: () => void;

  // Student Promotion, Transfer, Mutation & Graduation Actions
  submitPromotionProposal: (proposal: StudentPromotionProposal) => void;
  approvePromotionProposal: (proposalId: string, reviewerName: string) => void;
  rejectPromotionProposal: (proposalId: string, reviewerName: string, reason?: string) => void;
  directTransferStudent: (nisn: string, targetClass: ClassId, targetAcademicYear: string) => void;
  mutateOutStudent: (
    nisn: string,
    reason: string,
    sekolahTujuan: string,
    recorderName: string,
    isPermanent: boolean
  ) => void;
  graduateBatchStudents: (
    classId: ClassId,
    academicYear: string,
    processorName: string,
    notes?: string
  ) => void;
  restoreAlumniStudent: (alumniId: string, targetClass?: ClassId) => void;
  restoreMutatedStudent: (mutationId: string, targetClass?: ClassId) => void;

  setCollection: <K extends keyof Omit<AppState, 'proposals' | 'accounts' | 'alumni' | 'mutations' | 'currentUser' | 'activeKelas' | 'academicYear' | 'setCurrentUser' | 'initSessionFromStorage' | 'setActiveKelas' | 'setAcademicYear' | 'setAccounts' | 'updateUserAssignment' | 'resetAccountsToDefault' | 'submitPromotionProposal' | 'approvePromotionProposal' | 'rejectPromotionProposal' | 'directTransferStudent' | 'mutateOutStudent' | 'graduateBatchStudents' | 'restoreAlumniStudent' | 'restoreMutatedStudent' | 'setCollection' | 'resetStore'>>(
    key: K,
    data: AppState[K]
  ) => void;
  resetStore: () => void;
}

const initialSettings: SchoolSettings = {
  nama_aplikasi: 'SIMNI Administrasi Kelas',
  tahun_pelajaran: '2026-2027',
  nama_yayasan: 'Yayasan Sosial dan Pendidikan Bina Muda',
  nama_sekolah: 'SDIT Bina Muda Cicalengka',
  status_akreditasi: 'A',
  kota: 'Cicalengka',
  nomor_izin: 'No.421.2/1143-Disdikbud/2011'
};

const initialState = {
  currentUser: DEFAULT_USER_SESSION,
  accounts: PRESET_ACCOUNTS,
  proposals: INITIAL_PROPOSALS,
  alumni: INITIAL_ALUMNI,
  mutations: INITIAL_MUTATIONS,
  pengaturan: initialSettings,
  students: {},
  presensi: {},
  mapelTP: {},
  nilaiTP: {},
  catatan: {},
  jurnal: {},
  jadwal: {},
  dokumen: {},
  lpsTemplates: {},
  lpsReports: {},
  activeKelas: '3A' as ClassId,
  academicYear: '2026-2027'
};

export const useAppStore = create<AppState>((set) => ({
  ...initialState,

  initSessionFromStorage: () => {
    if (typeof window === 'undefined') return;
    try {
      const storedAccounts = getStoredAccounts();
      const storedProposals = getStoredProposals();
      const storedAlumni = getStoredAlumni();
      const storedMutations = getStoredMutations();
      const rawUser = localStorage.getItem('simni_current_user');
      const rawYear = localStorage.getItem('simni_academic_year');

      let user = DEFAULT_USER_SESSION;
      if (rawUser) {
        user = JSON.parse(rawUser) as UserSession;
      }
      // Re-sync user with latest stored accounts in case assignedClass or canonical uid was updated
      const matched = storedAccounts.find(
        (a) =>
          a.uid === user.uid ||
          (Boolean(user.email) && Boolean(a.email) && a.email.toLowerCase() === user.email.toLowerCase()) ||
          (user.uid === 'USR_001' && a.uid === 'aKyL89bhK0VPsZr6xmmEwzZFCZZ2')
      );
      if (matched) {
        user = {
          ...user,
          uid: matched.uid,
          name: matched.name || user.name,
          assignedClass: matched.assignedClass,
          subject: matched.subject,
          assignedGradeLevel: matched.assignedGradeLevel
        };
        if (rawUser) {
          localStorage.setItem('simni_current_user', JSON.stringify(user));
        }
      }

      set((state) => ({
        accounts: storedAccounts,
        proposals: storedProposals,
        alumni: storedAlumni,
        mutations: storedMutations,
        currentUser: user,
        activeKelas: resolveSafeActiveKelas(user, state.activeKelas),
        academicYear: rawYear || state.academicYear
      }));

      if (rawUser && user.uid) {
        void mutationQueue.onUserLogin(user.uid);
      }
    } catch (err) {
      console.error('Failed to parse session from localStorage', err);
    }
  },

  setCurrentUser: (user) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('simni_current_user', JSON.stringify(user));
      } catch (err) {
        console.warn('Failed to sync session storage:', err);
      }
    }
    set((state) => ({
      currentUser: user,
      activeKelas: resolveSafeActiveKelas(user, user.assignedClass || state.activeKelas)
    }));
    void mutationQueue.onUserLogin(user.uid);
  },

  setAccounts: (accounts) => {
    saveStoredAccounts(accounts);
    set((state) => {
      const matched = accounts.find(
        (a) =>
          a.uid === state.currentUser.uid ||
          (Boolean(state.currentUser.email) &&
            Boolean(a.email) &&
            a.email.toLowerCase() === state.currentUser.email.toLowerCase()) ||
          (state.currentUser.uid === 'USR_001' && a.uid === 'aKyL89bhK0VPsZr6xmmEwzZFCZZ2')
      );
      if (
        matched &&
        (matched.uid !== state.currentUser.uid ||
          (Boolean(matched.name) && matched.name !== state.currentUser.name) ||
          matched.assignedClass !== state.currentUser.assignedClass)
      ) {
        const nextUser = {
          ...state.currentUser,
          uid: matched.uid,
          name: matched.name || state.currentUser.name,
          assignedClass: matched.assignedClass,
          subject: matched.subject,
          assignedGradeLevel: matched.assignedGradeLevel
        };
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('simni_current_user', JSON.stringify(nextUser));
          } catch {
            // ignore
          }
        }
        void mutationQueue.onUserLogin(nextUser.uid);
        return { accounts, currentUser: nextUser };
      }
      return { accounts };
    });
  },

  submitPromotionProposal: (proposal) => {
    mutationQueue.enqueue('/api/students/promotions', 'POST', { action: 'submit_proposal', proposal });
    set((state) => {
      const nextProposals = [proposal, ...state.proposals.filter((p) => p.id !== proposal.id)];
      saveStoredProposals(nextProposals);
      return { proposals: nextProposals };
    });
  },

  approvePromotionProposal: (proposalId, reviewerName) => {
    mutationQueue.enqueue('/api/students/promotions', 'POST', { action: 'approve_proposal', proposalId });
    set((state) => {
      const targetProposal = state.proposals.find((p) => p.id === proposalId);

      const nextProposals = state.proposals.map((p) => {
        if (p.id === proposalId) {
          return {
            ...p,
            status: 'approved' as const,
            reviewedAt: new Date().toISOString(),
            reviewedBy: reviewerName
          };
        }
        return p;
      });
      saveStoredProposals(nextProposals);

      const updatedStudents = { ...state.students };
      let nextAlumni = state.alumni;

      if (targetProposal) {
        if (targetProposal.proposalType === 'graduation') {
          // Kelulusan rombel: arsipkan ke Alumni dan keluarkan dari rombel aktif
          const newAlumni: AlumniRecord[] = targetProposal.students.map((st) => ({
            id: `ALUMNI_${targetProposal.sourceAcademicYear.replace(/[^0-9]/g, '')}_${st.nisn}`,
            nisn: st.nisn,
            namaLengkap: st.namaLengkap,
            kelasTerakhir: targetProposal.fromClass,
            tahunLulus: targetProposal.sourceAcademicYear,
            tanggalLulus: new Date().toISOString().split('T')[0],
            diprosesOleh: reviewerName,
            keterangan: targetProposal.notes || `Kelulusan Siswa Rombel ${targetProposal.fromClass}`
          }));

          nextAlumni = [...newAlumni, ...state.alumni.filter((a) => !newAlumni.some((na) => na.nisn === a.nisn))];
          saveStoredAlumni(nextAlumni);

          // Hapus siswa dari rombel aktif
          for (const st of targetProposal.students) {
            delete updatedStudents[st.nisn];
          }
        } else {
          // Kenaikan rombel normal
          for (const st of targetProposal.students) {
            if (updatedStudents[st.nisn]) {
              updatedStudents[st.nisn] = {
                ...updatedStudents[st.nisn],
                Kelas: st.targetClass
              };
            }
          }
        }
      }

      return {
        proposals: nextProposals,
        students: updatedStudents,
        alumni: nextAlumni
      };
    });
  },

  rejectPromotionProposal: (proposalId, reviewerName, reason) => {
    mutationQueue.enqueue('/api/students/promotions', 'POST', { action: 'reject_proposal', proposalId, notes: reason });
    set((state) => {
      const nextProposals = state.proposals.map((p) => {
        if (p.id === proposalId) {
          return {
            ...p,
            status: 'rejected' as const,
            reviewedAt: new Date().toISOString(),
            reviewedBy: reviewerName,
            notes: reason || p.notes
          };
        }
        return p;
      });
      saveStoredProposals(nextProposals);
      return { proposals: nextProposals };
    });
  },

  directTransferStudent: (nisn, targetClass, targetAcademicYear) => {
    set((state) => {
      const student = state.students[nisn];
      if (!student) return state;
      const fromClass = student.Kelas;
      const resolvedYear = (targetAcademicYear || state.academicYear).replace(/\//g, '-');
      void mutationQueue.enqueue(
        '/api/students/promotions',
        'POST',
        {
          action: 'direct_transfer',
          nisn,
          fromClass,
          targetClass,
          academicYear: resolvedYear
        },
        state.currentUser?.uid
      );
      const updatedStudents = {
        ...state.students,
        [nisn]: {
          ...student,
          Kelas: targetClass
        }
      };
      return { students: updatedStudents };
    });
  },

  mutateOutStudent: (nisn, reason, sekolahTujuan, recorderName, isPermanent) => {
    set((state) => {
      const st = state.students[nisn];
      if (!st) return state;

      const record: StudentMutationRecord = {
        id: `MUT_${Date.now()}_${nisn}`,
        nisn,
        namaLengkap: st['Nama Lengkap'],
        kelasAsal: st.Kelas,
        tahunAjaran: state.academicYear,
        alasan: reason,
        sekolahTujuan: sekolahTujuan || undefined,
        tanggalMutasi: new Date().toISOString().split('T')[0],
        dicatatOleh: recorderName,
        tipe: isPermanent ? 'hapus_permanen' : 'mutasi_keluar'
      };

      const nextMutations = [record, ...state.mutations.filter((m) => m.nisn !== nisn)];
      saveStoredMutations(nextMutations);
      mutationQueue.enqueue('/api/students/promotions', 'POST', { action: 'mutate_student', record });

      const nextStudents = { ...state.students };
      delete nextStudents[nisn];

      return {
        students: nextStudents,
        mutations: nextMutations
      };
    });
  },

  graduateBatchStudents: (classId, academicYear, processorName, notes) => {
    set((state) => {
      const classStudents = Object.values(state.students).filter((s) => s.Kelas === classId);
      if (classStudents.length === 0) return state;

      const today = new Date().toISOString().split('T')[0];
      const newAlumni: AlumniRecord[] = classStudents.map((st) => ({
        id: `ALUMNI_${academicYear.replace(/[^0-9]/g, '')}_${st.NISN}`,
        nisn: st.NISN,
        namaLengkap: st['Nama Lengkap'],
        kelasTerakhir: classId,
        tahunLulus: academicYear,
        tanggalLulus: today,
        diprosesOleh: processorName,
        keterangan: notes || `Kelulusan Batch Siswa Kelas ${classId} Tahun Ajaran ${academicYear}`
      }));

      const nextAlumni = [...newAlumni, ...state.alumni.filter((a) => !newAlumni.some((na) => na.nisn === a.nisn))];
      saveStoredAlumni(nextAlumni);
      mutationQueue.enqueue('/api/students/promotions', 'POST', { action: 'graduate_batch', classId, academicYear, notes });

      const nextStudents = { ...state.students };
      for (const st of classStudents) {
        delete nextStudents[st.NISN];
      }

      return {
        students: nextStudents,
        alumni: nextAlumni
      };
    });
  },

  restoreAlumniStudent: (alumniId, targetClass) => {
    set((state) => {
      const record = state.alumni.find((a) => a.id === alumniId || a.nisn === alumniId);
      if (!record) return state;

      const resolvedTargetClass = targetClass || record.kelasTerakhir;
      const restoredStudent: Student = {
        ID_Siswa: `SISWA_${record.nisn}`,
        NISN: record.nisn,
        'Nama Lengkap': record.namaLengkap,
        Kelas: resolvedTargetClass,
        status: 'aktif'
      };

      const nextAlumni = state.alumni.filter((a) => a.id !== record.id);
      saveStoredAlumni(nextAlumni);
      void mutationQueue.enqueue(
        '/api/students/promotions',
        'POST',
        {
          action: 'restore_alumni',
          alumniId: record.id,
          nisn: record.nisn,
          targetClass: resolvedTargetClass,
          academicYear: state.academicYear.replace(/\//g, '-'),
          student: restoredStudent
        },
        state.currentUser?.uid
      );

      return {
        students: {
          ...state.students,
          [record.nisn]: restoredStudent
        },
        alumni: nextAlumni
      };
    });
  },

  restoreMutatedStudent: (mutationId, targetClass) => {
    set((state) => {
      const record = state.mutations.find((m) => m.id === mutationId);
      if (!record) return state;

      const resolvedTargetClass = targetClass || record.kelasAsal;
      const restoredStudent: Student = {
        ID_Siswa: `SISWA_${record.nisn}`,
        NISN: record.nisn,
        'Nama Lengkap': record.namaLengkap,
        Kelas: resolvedTargetClass,
        status: 'aktif'
      };

      const nextMutations = state.mutations.filter((m) => m.id !== mutationId);
      saveStoredMutations(nextMutations);
      void mutationQueue.enqueue(
        '/api/students/promotions',
        'POST',
        {
          action: 'restore_mutation',
          mutationId,
          nisn: record.nisn,
          targetClass: resolvedTargetClass,
          academicYear: state.academicYear.replace(/\//g, '-'),
          student: restoredStudent
        },
        state.currentUser?.uid
      );

      return {
        students: {
          ...state.students,
          [record.nisn]: restoredStudent
        },
        mutations: nextMutations
      };
    });
  },

  updateUserAssignment: (uid, assignedClass, subject, assignedGradeLevel) => {
    mutationQueue.enqueue('/api/accounts', 'POST', {
      action: 'update_assignment',
      payload: { uid, assignedClass, subject, assignedGradeLevel }
    });
    set((state) => {
      const nextAccounts = state.accounts.map((acc) => {
        if (acc.uid === uid) {
          return {
            ...acc,
            assignedClass,
            ...(subject !== undefined ? { subject } : {}),
            ...(assignedGradeLevel !== undefined ? { assignedGradeLevel } : {})
          };
        }
        return acc;
      });

      saveStoredAccounts(nextAccounts);

      // If the updated account is the active currentUser, sync currentUser and activeKelas immediately!
      let nextCurrentUser = state.currentUser;
      let nextActiveKelas = state.activeKelas;
      if (state.currentUser.uid === uid) {
        nextCurrentUser = {
          ...state.currentUser,
          assignedClass,
          ...(subject !== undefined ? { subject } : {}),
          ...(assignedGradeLevel !== undefined ? { assignedGradeLevel } : {})
        };
        if (typeof window !== 'undefined') {
          localStorage.setItem('simni_current_user', JSON.stringify(nextCurrentUser));
        }
        nextActiveKelas = resolveSafeActiveKelas(nextCurrentUser, assignedClass);
      }

      return {
        accounts: nextAccounts,
        currentUser: nextCurrentUser,
        activeKelas: nextActiveKelas
      };
    });
  },

  resetAccountsToDefault: () => {
    mutationQueue.enqueue('/api/accounts', 'POST', { action: 'reset_accounts' });
    saveStoredAccounts(PRESET_ACCOUNTS);
    set((state) => {
      const user = PRESET_ACCOUNTS.find((a) => a.uid === state.currentUser.uid) || DEFAULT_USER_SESSION;
      if (typeof window !== 'undefined') {
        localStorage.setItem('simni_current_user', JSON.stringify(user));
      }
      return {
        accounts: PRESET_ACCOUNTS,
        currentUser: user,
        activeKelas: resolveSafeActiveKelas(user, state.activeKelas)
      };
    });
  },

  setActiveKelas: (kelas) => set((state) => ({
    activeKelas: resolveSafeActiveKelas(state.currentUser, kelas)
  })),

  setAcademicYear: (year) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('simni_academic_year', year);
    }
    set({ academicYear: year });
  },

  setCollection: (key, data) => set({ [key]: data } as Partial<AppState>),

  resetStore: () => set(initialState)
}));
