// Vitest global test setup for SIMNI-NEXT
import { vi, beforeEach } from 'vitest';

// 1. Mandatory test session secret (min 32 chars)
process.env.SESSION_SECRET = 'simni-vitest-test-session-secret-strictly-min-32-chars-long';
process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
process.env.DATABASE_URL = 'https://simni-test-default-rtdb.firebaseio.com';
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-api-key';
process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = 'test-auth-domain.firebaseapp.com';
process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL = 'https://simni-test-default-rtdb.firebaseio.com';
process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'test-project-id';

// 2. Polyfill navigator.onLine safely (avoiding Node.js 24 read-only getter error)
if (typeof globalThis.navigator !== 'undefined') {
  try {
    Object.defineProperty(globalThis.navigator, 'onLine', {
      value: true,
      configurable: true,
      writable: true,
    });
  } catch {
    // Ignore if already defined
  }
}

// 3. Reset all mocks before each test
beforeEach(() => {
  vi.clearAllMocks();
});
