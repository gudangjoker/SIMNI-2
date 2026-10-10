import 'server-only';
import { dalGetAdministrative, dalSetAdministrative, dalTransactionAdministrative } from './core';
import { UserSession, ClassId, SpecialistSubject, SpecialistGradeLevel } from '@/types/auth';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';

export async function getAccountsDAL(): Promise<UserSession[]> {
  try {
    const data = await dalGetAdministrative<UserSession[]>('accounts/users');
    return data && data.length > 0 ? data : PRESET_ACCOUNTS;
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
  await dalTransactionAdministrative<UserSession[]>('accounts/users', (current) => {
    const list = current && current.length > 0 ? current : PRESET_ACCOUNTS;
    return list.map((acc) => {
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
  });
  return true;
}
