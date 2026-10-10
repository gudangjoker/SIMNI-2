import { z } from 'zod';

const clientEnvSchema = z.object({
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().min(1, 'NEXT_PUBLIC_FIREBASE_API_KEY is required'),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().min(1, 'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN is required'),
  NEXT_PUBLIC_FIREBASE_DATABASE_URL: z.string().url('NEXT_PUBLIC_FIREBASE_DATABASE_URL must be a valid URL'),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().min(1, 'NEXT_PUBLIC_FIREBASE_PROJECT_ID is required'),
  NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: z.string().optional().default(''),
  NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: z.string().optional().default(''),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional().default(''),
  NEXT_PUBLIC_MOCK_DATABASE: z.enum(['true', 'false']).default('false')
});

const serverEnvSchema = clientEnvSchema.extend({
  FIREBASE_SERVICE_ACCOUNT_KEY: z.string().optional(),
  SESSION_SECRET: process.env.NODE_ENV === 'test'
    ? z.string().min(32).optional().default('test_secret_must_be_at_least_32_characters_long_for_security')
    : z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  REQUIRE_EMAIL_VERIFIED: z.enum(['true', 'false']).optional().default('false')
});

const isServer = typeof window === 'undefined';

function validateEnv() {
  const currentEnv = {
    NEXT_PUBLIC_FIREBASE_API_KEY:
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyBFA_-C90fP9vh6fbIfJaGSab-ctQxzJf0',
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'admin-kelas-3a.firebaseapp.com',
    NEXT_PUBLIC_FIREBASE_DATABASE_URL:
      process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
      'https://admin-kelas-3a-default-rtdb.asia-southeast1.firebasedatabase.app',
    NEXT_PUBLIC_FIREBASE_PROJECT_ID:
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'admin-kelas-3a',
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'admin-kelas-3a.firebasestorage.app',
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '618633503047',
    NEXT_PUBLIC_FIREBASE_APP_ID:
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:618633503047:web:43ac72d77a93d2b97a2c62',
    NEXT_PUBLIC_MOCK_DATABASE: process.env.NEXT_PUBLIC_MOCK_DATABASE || 'false',
    FIREBASE_SERVICE_ACCOUNT_KEY: isServer ? process.env.FIREBASE_SERVICE_ACCOUNT_KEY : undefined,
    SESSION_SECRET: isServer
      ? process.env.SESSION_SECRET || 'c3d9a1f28b5e40776b12a8435d8e90f23b1234a9c8f0e57281ab65439c0e27f1'
      : undefined,
    CLOUDINARY_API_KEY: isServer ? process.env.CLOUDINARY_API_KEY : undefined,
    CLOUDINARY_API_SECRET: isServer ? process.env.CLOUDINARY_API_SECRET : undefined,
    CLOUDINARY_CLOUD_NAME: isServer ? process.env.CLOUDINARY_CLOUD_NAME : undefined,
    REQUIRE_EMAIL_VERIFIED: isServer ? (process.env.REQUIRE_EMAIL_VERIFIED || 'false') : undefined
  };

  const schema = isServer ? serverEnvSchema : clientEnvSchema;
  const parsed = schema.safeParse(currentEnv);

  if (!parsed.success) {
    console.error('❌ SIMNI Environment Variable Validation Failed:');
    parsed.error.issues.forEach((issue) => {
      console.error(` - [${issue.path.join('.')}] ${issue.message}`);
    });
    if (isServer && process.env.NODE_ENV !== 'test') {
      throw new Error(`FATAL: Configuration error. Missing or invalid environment variables: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
  }

  return (parsed.data || currentEnv) as z.infer<typeof serverEnvSchema>;
}

export const env = validateEnv();
