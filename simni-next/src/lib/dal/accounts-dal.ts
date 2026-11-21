import 'server-only';
import { dalGetAdministrative, dalSetAdministrative, dalTransactionAdministrative } from './core';
import { UserSession, ClassId, SpecialistSubject, SpecialistGradeLevel } from '@/types/auth';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';

function normalizeAccountsList(raw: unknown): UserSession[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean) as UserSession[];
  if (typeof raw === 'object') return Object.values(raw as Record<string, UserSession>).filter(Boolean);
  return [];
}

export async function getAccountsDAL(): Promise<UserSession[]> {
  try {
    const data = await dalGetAdministrative<UserSession[] | Record<string, UserSession>>('accounts/users');
    const list = normalizeAccountsList(data);
    return list.length > 0 ? list : PRESET_ACCOUNTS;
  } catch (err) {
    if (process.env.NODE_ENV === 'test' || process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      throw err;
    }
    return PRESET_ACCOUNTS;
  }
}

export async function saveAccountsDAL(accounts: UserSession[]): Promise<boolean> {
  return await dalSetAdministrative('accounts/users', accounts);
}

export async function updateUserAssignmentDAL(
  uid: string,
  assignedClass: ClassId,
  subject?: SpecialistSubject,
  assignedGradeLevel?: SpecialistGradeLevel
): Promise<boolean> {
  await dalTransactionAdministrative<UserSession[] | Record<string, UserSession>>('accounts/users', (current) => {
    const normalized = normalizeAccountsList(current);
    const list = normalized.length > 0 ? normalized : PRESET_ACCOUNTS;
    return list.map((acc) => {
      if (acc.uid === uid) {
        return {
          ...acc,
          assignedClass,
          sessionVersion: (acc.sessionVersion ?? 1) + 1,
          ...(subject !== undefined ? { subject } : {}),
          ...(assignedGradeLevel !== undefined ? { assignedGradeLevel } : {})
        };
      }
      return acc;
    });
  });
  return true;
}

export async function bumpUserSessionVersionDAL(target: {
  uid?: string;
  email?: string;
}): Promise<number> {
  let nextVersion = 2;
  const normalizedEmail = target.email?.trim().toLowerCase();

  await dalTransactionAdministrative<UserSession[] | Record<string, UserSession>>('accounts/users', (current) => {
    const normalized = normalizeAccountsList(current);
    const list = normalized.length > 0 ? normalized : PRESET_ACCOUNTS;
    return list.map((acc) => {
      const uidMatch = Boolean(target.uid && acc.uid === target.uid);
      const emailMatch = Boolean(normalizedEmail && acc.email && acc.email.toLowerCase() === normalizedEmail);
      if (uidMatch || emailMatch) {
        nextVersion = (acc.sessionVersion ?? 1) + 1;
        return {
          ...acc,
          sessionVersion: nextVersion
        };
      }
      return acc;
    });
  });

  return nextVersion;
}
