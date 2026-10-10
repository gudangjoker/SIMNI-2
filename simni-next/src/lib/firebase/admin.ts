import 'server-only';
import type { App } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Database } from 'firebase-admin/database';

let adminApp: App;
let adminAuth: Auth;
let adminDatabase: Database;

export function getFirebaseAdmin() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getApps, initializeApp, cert } = require('firebase-admin/app') as typeof import('firebase-admin/app');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getAuth } = require('firebase-admin/auth') as typeof import('firebase-admin/auth');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getDatabase } = require('firebase-admin/database') as typeof import('firebase-admin/database');

  if (!getApps().length) {
    const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || 'https://admin-kelas-3a-default-rtdb.asia-southeast1.firebasedatabase.app';

    if (serviceAccountKey) {
      let parsedKey: Record<string, unknown>;
      try {
        parsedKey = JSON.parse(serviceAccountKey);
      } catch {
        throw new Error('FATAL: Format FIREBASE_SERVICE_ACCOUNT_KEY bukan JSON yang valid.');
      }
      adminApp = initializeApp({
        credential: cert(parsedKey),
        databaseURL
      });
    } else {
      adminApp = initializeApp({
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'admin-kelas-3a',
        databaseURL
      });
    }
  } else {
    adminApp = getApps()[0]!;
  }

  adminAuth = getAuth(adminApp);
  adminDatabase = getDatabase(adminApp);

  return { adminApp, adminAuth, adminDatabase };
}
