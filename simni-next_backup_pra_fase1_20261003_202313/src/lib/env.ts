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
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional()
});

const isServer = typeof window === 'undefined';

function validateEnv() {
  const currentEnv = {
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_DATABASE_URL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_MOCK_DATABASE: process.env.NEXT_PUBLIC_MOCK_DATABASE,
    FIREBASE_SERVICE_ACCOUNT_KEY: isServer ? process.env.FIREBASE_SERVICE_ACCOUNT_KEY : undefined,
    CLOUDINARY_API_KEY: isServer ? process.env.CLOUDINARY_API_KEY : undefined,
    CLOUDINARY_API_SECRET: isServer ? process.env.CLOUDINARY_API_SECRET : undefined,
    CLOUDINARY_CLOUD_NAME: isServer ? process.env.CLOUDINARY_CLOUD_NAME : undefined
  };

  const schema = isServer ? serverEnvSchema : clientEnvSchema;
  const parsed = schema.safeParse(currentEnv);

  if (!parsed.success) {
    console.error('? SIMNI Environment Variable Validation Warning:');
    parsed.error.issues.forEach((issue) => {
      console.warn(` - [${issue.path.join('.')}] ${issue.message}`);
    });
  }

  return (parsed.data || currentEnv) as z.infer<typeof serverEnvSchema>;
}

export const env = validateEnv();
