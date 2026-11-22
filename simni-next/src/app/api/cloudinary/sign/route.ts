import crypto from 'crypto';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { workspaceIdForClass, isValidWorkspaceId } from '@/lib/auth/workspace-registry';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const SignRequestSchema = z.object({
  purpose: z.enum(['avatar', 'doc', 'logo']).default('doc'),
  workspaceId: z.string().regex(/^[a-zA-Z0-9_-]+$/).default('ws_admin'),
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

    if (!isValidWorkspaceId(workspaceId)) {
      return apiError(`Parameter workspaceId '${workspaceId}' tidak valid atau tidak terdaftar.`, undefined, 400);
    }

    // Non-superuser & non-operator hanya boleh meminta tanda tangan untuk ruang kerja kelas yang diampu
    if (auth.session?.role !== 'superuser' && auth.session?.role !== 'operator') {
      if (auth.session?.role === 'kepala_sekolah') {
        return apiError('Akses ditolak: Kepala Sekolah berada dalam mode supervisi (read-only).', undefined, 403);
      }
      if (auth.session?.role === 'guru_mapel') {
        if (purpose === 'doc' || purpose === 'logo') {
          return apiError('Akses ditolak: Guru mapel tidak berwenang menandatangani unggahan dokumen atau logo.', undefined, 403);
        }
        const gradeLevel = auth.session.assignedGradeLevel;
        if (!gradeLevel) {
          return apiError('Akses ditolak: Jenjang penugasan guru mapel belum ditetapkan.', undefined, 403);
        }
        const specialistSelfWs = new Set([
          'ws_komputer',
          'ws_bahasa_inggris',
          'ws_bahasa_arab',
          'ws_btq',
          'ws_tahfidz',
          'ws_bahasa_sunda',
          'ws_seni_musik',
          'ws_seni_rupa'
        ]);
        const isLower = workspaceId.startsWith('ws_kelas1') || workspaceId.startsWith('ws_kelas2') || workspaceId.startsWith('ws_kelas3') || workspaceId === 'ws_pjok_123' || workspaceId === 'ws_pai_123' || workspaceId === 'ws_pjok' || specialistSelfWs.has(workspaceId);
        const isUpper = workspaceId.startsWith('ws_kelas4') || workspaceId.startsWith('ws_kelas5') || workspaceId.startsWith('ws_kelas6') || workspaceId === 'ws_pjok_456' || workspaceId === 'ws_pai_456' || specialistSelfWs.has(workspaceId);
        if ((gradeLevel === '1-3' && !isLower) || (gradeLevel === '4-6' && !isUpper)) {
          return apiError('Akses ditolak: Anda hanya berwenang mengunggah berkas pada jenjang kelas yang Anda ampu.', undefined, 403);
        }
      } else {
        if (purpose === 'doc') {
          return apiError('Akses ditolak: Guru kelas tidak berwenang menandatangani unggahan dokumen arsip.', undefined, 403);
        }
        if (!auth.session?.assignedClass) {
          return apiError('Akses ditolak: Pengguna tidak memiliki kelas penugasan yang valid.', undefined, 403);
        }
        const allowedWs = workspaceIdForClass(auth.session.assignedClass);
        if (workspaceId !== allowedWs) {
          return apiError(`Akses ditolak: Anda hanya berwenang menandatangani unggahan untuk ruang kerja kelas Anda (${allowedWs}).`, undefined, 403);
        }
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
