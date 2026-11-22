import { ClassId, SpecialistSubject, SpecialistGradeLevel } from '@/types/auth';

export const OWNER_EMAIL = 'unggaran.sditbm@gmail.com';
export const VIP_EMAIL = 'anur.auliya01@gmail.com';

export function workspaceIdForClass(classId: ClassId): string {
  if (classId === 'PJOK') return 'ws_pjok_123';
  if (classId === 'PAI') return 'ws_pai_123';
  return `ws_kelas${classId.toLowerCase()}`;
}

export function workspaceIdForSpecialist(subject: SpecialistSubject, gradeLevel?: SpecialistGradeLevel): string {
  if (subject === 'PJOK') {
    return gradeLevel === '4-6' ? 'ws_pjok_456' : 'ws_pjok_123';
  }
  if (subject === 'PAI') {
    return gradeLevel === '4-6' ? 'ws_pai_456' : 'ws_pai_123';
  }
  return `ws_${subject.toLowerCase().replace(/\s+/g, '_')}`;
}

export const LOWER_CLASSES: ClassId[] = ['1A', '1B', '2A', '2B', '3A', '3B'];
export const UPPER_CLASSES: ClassId[] = ['4A', '4B', '5A', '5B', '6A', '6B'];
export const ALL_STANDARD_CLASSES: ClassId[] = [...LOWER_CLASSES, ...UPPER_CLASSES];

export function getAllowedClassesForSpecialist(gradeLevel?: SpecialistGradeLevel): ClassId[] {
  if (gradeLevel === '1-3') return LOWER_CLASSES;
  if (gradeLevel === '4-6') return UPPER_CLASSES;
  return ALL_STANDARD_CLASSES;
}

export function isOwnerEmail(email: string): boolean {
  return email?.toLowerCase().trim() === OWNER_EMAIL;
}

export function isVipEmail(email: string): boolean {
  return email?.toLowerCase().trim() === VIP_EMAIL;
}

export const ALL_WORKSPACES: { classId: ClassId; workspaceId: string }[] = [
  '1A', '1B', '2A', '2B', '3A', '3B',
  '4A', '4B', '5A', '5B', '6A', '6B',
  'PJOK'
].map((c) => ({ classId: c as ClassId, workspaceId: workspaceIdForClass(c as ClassId) }));

// Allowlist resmi seluruh workspace
export const VALID_WORKSPACE_IDS = new Set<string>([
  ...ALL_WORKSPACES.map((w) => w.workspaceId),
  'ws_pjok',
  'ws_pjok_123',
  'ws_pjok_456',
  'ws_pai_123',
  'ws_pai_456',
  'ws_komputer',
  'ws_bahasa_inggris',
  'ws_bahasa_arab',
  'ws_bahasa_sunda',
  'ws_seni_musik',
  'ws_seni_rupa',
  'ws_btq',
  'ws_tahfidz',
  'ws_admin'
]);

export function isValidWorkspaceId(id: string): boolean {
  return VALID_WORKSPACE_IDS.has(id);
}


