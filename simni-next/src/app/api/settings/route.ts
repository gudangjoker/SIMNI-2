import { NextRequest } from 'next/server';
import { getSchoolSettingsDAL, saveSchoolSettingsDAL } from '@/lib/dal/settings-dal';
import { getAccountsDAL, saveAccountsDAL } from '@/lib/dal/accounts-dal';
import { SchoolSettingsSchema } from '@/lib/validations/settings-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { requireAuth, _clearAccountsCacheForTesting } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeSchoolSettingsDTO } from '@/lib/security/dto';
import { DalError, dalSet, dalUpdate } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { checkContentLength, MAX_BATCH_GRADES_BYTES } from '@/lib/security/request-size';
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
  const sizeError = checkContentLength(request, MAX_BATCH_GRADES_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request, ['superuser', 'operator', 'guru_kelas']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();

      if (body && body.action === 'restore_class_backup') {
        const classIdParsed = ClassIdSchema.safeParse(body.classId || body.payload?.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(
          body.academicYear || body.payload?.academicYear || '2026-2027'
        );
        if (!classIdParsed.success || !yearParsed.success || !body.payload?.data) {
          return apiError('Parameter pemulihan cadangan kelas tidak valid.', undefined, 400);
        }

        const classId = classIdParsed.data;
        const academicYear = yearParsed.data;
        const mode: 'overwrite' | 'merge' = body.mode === 'merge' ? 'merge' : 'overwrite';
        const data = body.payload.data as Record<string, unknown>;

        if (!canWriteClass(auth.session, classId, { category: 'settings' })) {
          return apiError('Akses ditolak: Anda tidak berwenang memulihkan cadangan kelas ini.', undefined, 403);
        }

        if (mode === 'overwrite') {
          await Promise.all([
            dalSet('Siswa', data.students || {}, classId, academicYear),
            dalSet('Presensi', data.presensi || {}, classId, academicYear),
            dalSet('Mapel_TP', data.mapelTP || {}, classId, academicYear),
            dalSet('Nilai_TP', data.nilaiTP || {}, classId, academicYear),
            dalSet('Jurnal', data.jurnal || {}, classId, academicYear),
            dalSet('Catatan', data.catatan || {}, classId, academicYear),
            data.dokumen ? dalSet('Dokumen', data.dokumen, classId, academicYear) : Promise.resolve(true),
            data.jadwal ? dalSet('Jadwal', data.jadwal, classId, academicYear) : Promise.resolve(true)
          ]);
        } else {
          const logicalUpdates: Record<string, unknown> = {};
          const addCollectionUpdates = (logicalPrefix: string, obj: unknown) => {
            if (obj && typeof obj === 'object') {
              for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
                logicalUpdates[`${logicalPrefix}/${k}`] = v;
              }
            }
          };
          addCollectionUpdates('Siswa', data.students);
          addCollectionUpdates('Presensi', data.presensi);
          addCollectionUpdates('Mapel_TP', data.mapelTP);
          addCollectionUpdates('Nilai_TP', data.nilaiTP);
          addCollectionUpdates('Jurnal', data.jurnal);
          addCollectionUpdates('Catatan', data.catatan);
          addCollectionUpdates('Dokumen', data.dokumen);
          addCollectionUpdates('Jadwal', data.jadwal);

          if (Object.keys(logicalUpdates).length > 0) {
            await dalUpdate(logicalUpdates, classId, academicYear);
          }
        }

        if (data.pengaturan && typeof data.pengaturan === 'object') {
          const settingsParsed = SchoolSettingsSchema.safeParse(data.pengaturan);
          if (settingsParsed.success) {
            await saveSchoolSettingsDAL(settingsParsed.data, classId, academicYear);
          }
        }

        return apiSuccess({ restored: true, classId, academicYear });
      }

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
