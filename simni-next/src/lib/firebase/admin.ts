import 'server-only';
import { getApps, initializeApp, cert, App } from 'firebase-admin/app';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getDatabase, Database } from 'firebase-admin/database';

let adminApp: App;
let adminAuth: Auth;
let adminDatabase: Database;

export function getFirebaseAdmin() {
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
      if (process.env.NODE_ENV === 'production') {
        throw new Error('FATAL: FIREBASE_SERVICE_ACCOUNT_KEY wajib dikonfigurasikan pada mode produksi.');
      }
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
