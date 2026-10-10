import crypto from 'crypto';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const SignRequestSchema = z.object({
  purpose: z.enum(['avatar', 'doc', 'logo']).default('doc'),
  workspaceId: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('common'),
  academicYearId: z.string().regex(/^\d{4}(-\d{4})?$/).default('2026')
});

export async function POST(req: Request) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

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

    // Non-superuser hanya boleh meminta tanda tangan untuk ruang kerja kelas yang ditugaskan
    if (auth.session?.role !== 'superuser') {
      if (!auth.session?.assignedClass) {
        return apiError('Akses ditolak: Pengguna tidak memiliki kelas penugasan yang valid.', undefined, 403);
      }
      const allowedWs = workspaceIdForClass(auth.session.assignedClass);
      if (workspaceId !== allowedWs) {
        return apiError(`Akses ditolak: Anda hanya berwenang menandatangani unggahan untuk ruang kerja kelas Anda (${allowedWs}).`, undefined, 403);
      }
    }

    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;

    // Fail-closed: Tolak jika kredensial Cloudinary belum dikonfigurasi di server
    if (!apiKey || !apiSecret || !cloudName) {
      return apiError('Layanan penyimpanan media Cloudinary belum dikonfigurasi pada server.', undefined, 503);
    }

    const timestamp = Math.round(new Date().getTime() / 1000);
    const publicId = `simni/${workspaceId}/${academicYearId}/${purpose}/${crypto.randomUUID()}`;

    // Parameter diurutkan secara alfabetis (public_id mendahului timestamp) sesuai standar Cloudinary
    const paramsToSign = `public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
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
