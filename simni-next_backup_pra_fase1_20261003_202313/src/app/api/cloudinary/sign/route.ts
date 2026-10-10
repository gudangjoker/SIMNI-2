import crypto from 'crypto';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const SignRequestSchema = z.object({
  purpose: z.enum(['avatar', 'doc', 'logo', 'general']).default('doc'),
  workspaceId: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('common'),
  academicYearId: z.string().regex(/^\d{4}(-\d{4})?$/).default('2026')
});

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = SignRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError('Parameter tanda tangan Cloudinary tidak valid.', undefined, 400);
    }

    const { purpose, workspaceId, academicYearId } = parsed.data;

    const apiKey = process.env.CLOUDINARY_API_KEY || 'mock_api_key';
    const apiSecret = process.env.CLOUDINARY_API_SECRET || 'mock_api_secret';
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME || 'mock_cloud_name';

    const timestamp = Math.round(new Date().getTime() / 1000);
    const publicId = `simni/${workspaceId}/${academicYearId}/${purpose}/${crypto.randomUUID()}`;

    const paramsToSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
    // Use secure SHA-256 instead of deprecated SHA-1
    const signature = crypto.createHash('sha256').update(paramsToSign).digest('hex');

    return apiSuccess({
      signature,
      timestamp,
      publicId,
      apiKey,
      cloudName,
      algorithm: 'sha256'
    });
  } catch (err: unknown) {
    return apiError('Gagal menghasilkan tanda tangan Cloudinary.', err, 500);
  }
}
