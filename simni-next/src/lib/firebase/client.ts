import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getDatabase, Database } from 'firebase/database';
import { getAuth, Auth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { firebaseConfig } from './config';

let app: FirebaseApp;
let database: Database;
let auth: Auth;

export function getFirebaseClient() {
  const existingApps = getApps();
  const defaultApp = existingApps.find((a) => a.name === '[DEFAULT]');

  if (!defaultApp) {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    if (typeof window !== 'undefined') {
      void setPersistence(auth, browserLocalPersistence);
    }
  } else {
    app = getApp();
    auth = getAuth(app);
  }

  // Unified Firebase project (simni-pro-app): Auth and RTDB share the exact same authenticated app instance
  database = getDatabase(app);

  return { app, database, auth };
}
