export type Role = 'superuser' | 'vip' | 'teacher';

export type UserRole = 'superuser' | 'kepala_sekolah' | 'operator' | 'guru_kelas' | 'guru_mapel';

export type SpecialistGradeLevel = '1-3' | '4-6' | 'all';

export type SpecialistSubject = 'PJOK' | 'PAI' | 'Bahasa Inggris' | 'Bahasa Arab' | 'Komputer' | 'Bahasa Sunda' | 'Seni Musik' | 'Seni Rupa' | 'BTQ' | 'Tahfidz';

export type ClassId = 
  | '1A' | '1B' | '2A' | '2B' | '3A' | '3B' 
  | '4A' | '4B' | '5A' | '5B' | '6A' | '6B' 
  | 'PJOK' | 'PAI';

export interface UserSession {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  assignedClass: ClassId;
  subject?: SpecialistSubject;
  assignedGradeLevel?: SpecialistGradeLevel;
  status?: 'active' | 'inactive' | 'suspended' | 'pending_approval' | 'pending';
  sessionVersion?: number;
  registrationId?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  status: 'active' | 'suspended' | 'pending_approval';
  role: Role;
  workspaceId: string;
  classId: ClassId;
  activeAcademicYearId: string;
  assignmentRevision: number;
}

export interface AccessContext {
  uid: string;
  email: string;
  role: Role;
  workspaceId: string;
  classId: ClassId;
  activeAcademicYearId: string;
  status: string;
  assignmentRevision: number;
  offlineLeaseExpiresAt?: number;
}
