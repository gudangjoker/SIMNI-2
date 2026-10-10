import { NextRequest } from 'next/server';
import { getSchoolSettingsDAL, saveSchoolSettingsDAL } from '@/lib/dal/settings-dal';
import { SchoolSettingsSchema } from '@/lib/validations/settings-schema';
import { ClassIdSchema } from '@/lib/validations/common-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeSchoolSettingsDTO } from '@/lib/security/dto';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const { searchParams } = new URL(request.url);
    const classIdRaw = searchParams.get('classId') || '3A';
    const academicYear = searchParams.get('academicYear') || '2026-2027';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    const data = await getSchoolSettingsDAL(classIdParsed.data, academicYear);
    return apiSuccess(toSafeSchoolSettingsDTO(data));
  } catch (err) {
    return apiError('Gagal memuat pengaturan sekolah.', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    const body = await request.json();
    const payloadSchema = z.object({
      settings: SchoolSettingsSchema,
      classId: ClassIdSchema,
      academicYear: z.string().regex(/^\d{4}-\d{4}$/)
    });

    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
    }

    await saveSchoolSettingsDAL(parsed.data.settings, parsed.data.classId, parsed.data.academicYear);
    return apiSuccess(toSafeSchoolSettingsDTO(parsed.data.settings));
  } catch (err) {
    return apiError('Gagal memperbarui pengaturan sekolah.', err);
  }
}
