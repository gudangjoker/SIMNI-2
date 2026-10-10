import { NextRequest } from 'next/server';
import { getSchoolSettingsDAL, saveSchoolSettingsDAL } from '@/lib/dal/settings-dal';
import { getAccountsDAL, saveAccountsDAL } from '@/lib/dal/accounts-dal';
import { SchoolSettingsSchema } from '@/lib/validations/settings-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { requireAuth, _clearAccountsCacheForTesting } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeSchoolSettingsDTO } from '@/lib/security/dto';
import { DalError } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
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
    const academicYearRaw = searchParams.get('academicYear') || '2026-2027';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    const yearParsed = AcademicYearParamSchema.safeParse(academicYearRaw);
    if (!yearParsed.success) {
      return apiError('Parameter academicYear tidak valid (format: YYYY-YYYY).', undefined, 400);
    }
    const academicYear = yearParsed.data;

    if (!canReadClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang membaca pengaturan kelas ${classIdParsed.data}.`, undefined, 403);
    }

    const data = await getSchoolSettingsDAL(classIdParsed.data, academicYear);
    return apiSuccess(toSafeSchoolSettingsDTO(data));
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal memuat pengaturan sekolah.', err);
  }
}

export async function POST(request: NextRequest) {
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request, ['superuser', 'operator', 'guru_kelas']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const payloadSchema = z.object({
        settings: SchoolSettingsSchema,
        classId: ClassIdSchema,
        academicYear: AcademicYearParamSchema
      });

      const parsed = payloadSchema.safeParse(body);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }

      if (!canWriteClass(auth.session, parsed.data.classId, { category: 'settings' })) {
        return apiError('Akses ditolak: Anda tidak berwenang mengubah pengaturan kelas ini.', undefined, 403);
      }

      await saveSchoolSettingsDAL(parsed.data.settings, parsed.data.classId, parsed.data.academicYear);

      if (process.env.NODE_ENV !== 'test' && parsed.data.settings.wali_kelas?.trim() && auth.session) {
        try {
          const session = auth.session;
          const newName = parsed.data.settings.wali_kelas.trim();
          const accounts = await getAccountsDAL();
          let changed = false;
          const nextAccounts = accounts.map((acc) => {
            const isMatch =
              acc.uid === session.uid ||
              (Boolean(session.email) &&
                Boolean(acc.email) &&
                acc.email.toLowerCase() === session.email.toLowerCase());
            if (isMatch && acc.name !== newName) {
              changed = true;
              return { ...acc, name: newName };
            }
            return acc;
          });
          if (changed) {
            await saveAccountsDAL(nextAccounts);
            _clearAccountsCacheForTesting();
          }
        } catch (syncNameErr) {
          console.warn('[Settings API] Gagal menyinkronkan nama profil guru ke akun:', syncNameErr);
        }
      }

      return apiSuccess(toSafeSchoolSettingsDTO(parsed.data.settings));
    } catch (err: unknown) {
      if (err instanceof Error && err.message.startsWith('CONFLICT_VERSION')) {
        return apiError(err.message.replace('CONFLICT_VERSION: ', ''), undefined, 409);
      }
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      return apiError('Gagal memperbarui pengaturan sekolah.', err);
    }
  });
}
