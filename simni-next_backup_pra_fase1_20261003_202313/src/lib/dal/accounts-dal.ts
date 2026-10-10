import 'server-only';
import { dalGetAdministrative, dalSetAdministrative } from './core';
import { UserSession, ClassId, SpecialistSubject } from '@/types/auth';
import { PRESET_ACCOUNTS } from '@/lib/auth/access-policy';

export async function getAccountsDAL(): Promise<UserSession[]> {
  const data = await dalGetAdministrative<UserSession[]>('accounts/users');
  return data && data.length > 0 ? data : PRESET_ACCOUNTS;
}

export async function saveAccountsDAL(accounts: UserSession[]): Promise<boolean> {
  return await dalSetAdministrative('accounts/users', accounts);
}

export async function updateUserAssignmentDAL(
  uid: string,
  assignedClass: ClassId,
  subject?: SpecialistSubject
): Promise<boolean> {
  const accounts = await getAccountsDAL();
  const nextAccounts = accounts.map((acc) => {
    if (acc.uid === uid) {
      return {
        ...acc,
        assignedClass,
        ...(subject !== undefined ? { subject } : {})
      };
    }
    return acc;
  });
  return await saveAccountsDAL(nextAccounts);
}
