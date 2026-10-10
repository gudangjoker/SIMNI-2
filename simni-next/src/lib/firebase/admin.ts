import 'server-only';
import type { App } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Database } from 'firebase-admin/database';

let adminApp: App;
let adminAuth: Auth;
let adminDatabase: Database;

const DEFAULT_RTDB_URL = 'https://simni-pro-app-default-rtdb.asia-southeast1.firebasedatabase.app';

function createRestDatabase(baseUrl: string): Database {
  const cleanBase = baseUrl.replace(/\/+$/, '');

  function createRef(rawPath = '') {
    const cleanPath = rawPath.replace(/^\/+|\/+$/g, '');
    const targetUrl = cleanPath ? `${cleanBase}/${cleanPath}.json` : `${cleanBase}/.json`;

    const refObj = {
      async get() {
        const res = await fetch(targetUrl, { method: 'GET', cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`RTDB GET failed (${res.status}) on ${cleanPath}`);
        }
        const data = await res.json();
        return {
          exists: () => data !== null && data !== undefined,
          val: () => data
        };
      },
      async set(value: unknown) {
        const res = await fetch(targetUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(value ?? null),
          cache: 'no-store'
        });
        if (!res.ok) {
          throw new Error(`RTDB PUT failed (${res.status}) on ${cleanPath}`);
        }
      },
      async update(values: Record<string, unknown>) {
        const res = await fetch(targetUrl, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(values),
          cache: 'no-store'
        });
        if (!res.ok) {
          throw new Error(`RTDB PATCH failed (${res.status}) on ${cleanPath}`);
        }
      },
      async remove() {
        const res = await fetch(targetUrl, { method: 'DELETE', cache: 'no-store' });
        if (!res.ok) {
          throw new Error(`RTDB DELETE failed (${res.status}) on ${cleanPath}`);
        }
      },
      async transaction(updater: (current: unknown) => unknown) {
        const snap = await refObj.get();
        const currentVal = snap.val();
        const nextVal = updater(currentVal);
        if (nextVal === undefined) {
          return { committed: false, snapshot: snap };
        }
        await refObj.set(nextVal);
        return {
          committed: true,
          snapshot: {
            exists: () => nextVal !== null && nextVal !== undefined,
            val: () => nextVal
          }
        };
      },
      orderByChild(childKey: string) {
        return {
          limitToLast(limit: number) {
            return {
              async get() {
                const snap = await refObj.get();
                if (!snap.exists()) return snap;
                const raw = snap.val();
                if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return snap;
                const entries = Object.entries(raw as Record<string, Record<string, unknown>>);
                entries.sort((a, b) => Number(a[1]?.[childKey] ?? 0) - Number(b[1]?.[childKey] ?? 0));
                const sliced = Object.fromEntries(entries.slice(-limit));
                return {
                  exists: () => Object.keys(sliced).length > 0,
                  val: () => sliced
                };
              }
            };
          }
        };
      }
    };

    return refObj;
  }

  return {
    ref: (path?: string) => createRef(path || '')
  } as unknown as Database;
}

export function getFirebaseAdmin() {
  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  const databaseURL = process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL || DEFAULT_RTDB_URL;

  if (!serviceAccountKey && process.env.NODE_ENV !== 'test') {
    if (!adminDatabase) {
      adminDatabase = createRestDatabase(databaseURL);
    }
    const stubAuth = {
      async setCustomUserClaims() {},
      async revokeRefreshTokens() {},
      async getUserByEmail(email: string) {
        return { uid: `usr_${email.toLowerCase()}`, email };
      },
      async updateUser() {},
      async createUser(props: { email: string; displayName?: string }) {
        return { uid: `usr_${Date.now()}`, email: props.email, displayName: props.displayName };
      }
    } as unknown as Auth;

    return {
      adminApp: {} as App,
      adminAuth: stubAuth,
      adminDatabase
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getApps, initializeApp, cert } = require('firebase-admin/app') as typeof import('firebase-admin/app');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getAuth } = require('firebase-admin/auth') as typeof import('firebase-admin/auth');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getDatabase } = require('firebase-admin/database') as typeof import('firebase-admin/database');

  if (!getApps().length) {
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
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'simni-pro-app',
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
