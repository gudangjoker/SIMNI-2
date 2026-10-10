import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getDatabase, Database } from 'firebase/database';
import { getAuth, Auth, setPersistence, browserLocalPersistence } from 'firebase/auth';
import { firebaseConfig } from './config';

let app: FirebaseApp;
let dbApp: FirebaseApp;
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

  if (process.env.NODE_ENV === 'test' || !firebaseConfig.databaseURL?.includes('simni-pro-app')) {
    database = getDatabase(app);
  } else {
    const existingDbApp = existingApps.find((a) => a.name === 'simni-pro-db');
    dbApp =
      existingDbApp ||
      initializeApp(
        {
          apiKey: 'AIzaSyBaMzTXxsg6acwxDwCWbj2PrGLKtXroeow',
          projectId: 'simni-pro-app',
          databaseURL: firebaseConfig.databaseURL
        },
        'simni-pro-db'
      );
    database = getDatabase(dbApp);
  }

  return { app, database, auth };
}
