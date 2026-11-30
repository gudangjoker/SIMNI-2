import { NextRequest } from 'next/server';
import { getSchoolSettingsDAL, saveSchoolSettingsDAL } from '@/lib/dal/settings-dal';
import { SchoolSettingsSchema } from '@/lib/validations/settings-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { requireAuth, invalidateAccountsCache } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { toSafeSchoolSettingsDTO } from '@/lib/security/dto';
import { DalError, dalSet, dalUpdate, dalTransactionAdministrative } from '@/lib/dal/core';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { UserSession } from '@/types/auth';
import { withIdempotency } from '@/lib/security/idempotency';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { checkContentLength, MAX_BATCH_GRADES_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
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
        // Operator dilarang menimpa nilai, presensi, jurnal, dan catatan kelas
        if (auth.session?.role === 'operator') {
          return apiError('Akses ditolak: Operator tidak berwenang memulihkan data akademik kelas (nilai, presensi, jurnal, catatan).', undefined, 403);
        }

        const classIdParsed = ClassIdSchema.safeParse(body.classId || body.payload?.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(
          body.academicYear || body.payload?.academicYear || '2026-2027'
        );
        if (!classIdParsed.success || !yearParsed.success || !body.payload?.data || typeof body.payload.data !== 'object') {
          return apiError('Parameter pemulihan cadangan kelas tidak valid.', undefined, 400);
        }

        const classId = classIdParsed.data;
        const academicYear = yearParsed.data;
        const mode: 'overwrite' | 'merge' = body.mode === 'merge' ? 'merge' : 'overwrite';
        const data = body.payload.data as Record<string, unknown>;

        if (!canWriteClass(auth.session, classId, { category: 'settings' })) {
          return apiError('Akses ditolak: Anda tidak berwenang memulihkan cadangan kelas ini.', undefined, 403);
        }

        try {
          await assertWritableAcademicYear(academicYear, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        if (
          auth.session?.role === 'guru_kelas' &&
          data.dokumen &&
          typeof data.dokumen === 'object' &&
          !Array.isArray(data.dokumen) &&
          Object.keys(data.dokumen as Record<string, unknown>).length > 0
        ) {
          return apiError('Akses ditolak: Guru kelas tidak berwenang memulihkan koleksi dokumen.', undefined, 403);
        }

        const SAFE_COLLECTION_KEY = /^[a-zA-Z0-9_-]{1,120}$/;
        const validateCollectionObject = (obj: unknown, label: string): Record<string, unknown> | null => {
          if (obj === undefined || obj === null) return null;
          if (typeof obj !== 'object' || Array.isArray(obj)) {
            throw new Error(`INVALID_BACKUP_PAYLOAD: Koleksi '${label}' harus berupa objek.`);
          }
          const rec = obj as Record<string, unknown>;
          const entries = Object.entries(rec);
          if (entries.length > 2000) {
            throw new Error(`INVALID_BACKUP_PAYLOAD: Koleksi '${label}' melebihi batas maksimal 2000 entri.`);
          }
          for (const [key, item] of entries) {
            if (!SAFE_COLLECTION_KEY.test(key)) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: Key tidak valid pada koleksi '${label}'.`);
            }
            if (!item || typeof item !== 'object' || Array.isArray(item)) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: Item '${key}' pada koleksi '${label}' harus berupa objek.`);
            }
            const itemRec = item as Record<string, unknown>;
            if (itemRec.Kelas !== undefined && (typeof itemRec.Kelas !== 'string' || itemRec.Kelas !== classId)) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: Field Kelas pada koleksi '${label}' tidak cocok dengan kelas target ('${classId}').`);
            }
            if (typeof itemRec.foto === 'string' && itemRec.foto.trim() !== '' && !/^https:\/\//i.test(itemRec.foto.trim())) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: URL foto pada koleksi '${label}' wajib menggunakan HTTPS.`);
            }
            if (typeof itemRec.url_file === 'string' && !/^https:\/\//i.test(itemRec.url_file.trim())) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: URL dokumen pada koleksi '${label}' wajib menggunakan HTTPS.`);
            }
            if (/javascript:/i.test(JSON.stringify(itemRec))) {
              throw new Error(`INVALID_BACKUP_PAYLOAD: Skema URL berbahaya terdeteksi pada koleksi '${label}'.`);
            }
          }
          return rec;
        };

        let studentsObj: Record<string, unknown> | null;
        let presensiObj: Record<string, unknown> | null;
        let mapelTPObj: Record<string, unknown> | null;
        let nilaiTPObj: Record<string, unknown> | null;
        let jurnalObj: Record<string, unknown> | null;
        let catatanObj: Record<string, unknown> | null;
        let dokumenObj: Record<string, unknown> | null;
        let jadwalObj: Record<string, unknown> | null;
        try {
          studentsObj = validateCollectionObject(data.students, 'students');
          presensiObj = validateCollectionObject(data.presensi, 'presensi');
          mapelTPObj = validateCollectionObject(data.mapelTP, 'mapelTP');
          nilaiTPObj = validateCollectionObject(data.nilaiTP, 'nilaiTP');
          jurnalObj = validateCollectionObject(data.jurnal, 'jurnal');
          catatanObj = validateCollectionObject(data.catatan, 'catatan');
          dokumenObj = validateCollectionObject(data.dokumen, 'dokumen');
          jadwalObj = validateCollectionObject(data.jadwal, 'jadwal');
        } catch (validationErr) {
          const msg = validationErr instanceof Error ? validationErr.message.replace('INVALID_BACKUP_PAYLOAD: ', '') : 'Payload cadangan tidak valid.';
          return apiError(msg, undefined, 400);
        }

        if (mode === 'overwrite') {
          await Promise.all([
            studentsObj !== null ? dalSet('Siswa', studentsObj, classId, academicYear) : Promise.resolve(true),
            presensiObj !== null ? dalSet('Presensi', presensiObj, classId, academicYear) : Promise.resolve(true),
            mapelTPObj !== null ? dalSet('Mapel_TP', mapelTPObj, classId, academicYear) : Promise.resolve(true),
            nilaiTPObj !== null ? dalSet('Nilai_TP', nilaiTPObj, classId, academicYear) : Promise.resolve(true),
            jurnalObj !== null ? dalSet('Jurnal', jurnalObj, classId, academicYear) : Promise.resolve(true),
            catatanObj !== null ? dalSet('Catatan', catatanObj, classId, academicYear) : Promise.resolve(true),
            dokumenObj !== null ? dalSet('Dokumen', dokumenObj, classId, academicYear) : Promise.resolve(true),
            jadwalObj !== null ? dalSet('Jadwal', jadwalObj, classId, academicYear) : Promise.resolve(true)
          ]);
        } else {
          const logicalUpdates: Record<string, unknown> = {};
          const addCollectionUpdates = (logicalPrefix: string, obj: Record<string, unknown> | null) => {
            if (obj) {
              for (const [k, v] of Object.entries(obj)) {
                logicalUpdates[`${logicalPrefix}/${k}`] = v;
              }
            }
          };
          addCollectionUpdates('Siswa', studentsObj);
          addCollectionUpdates('Presensi', presensiObj);
          addCollectionUpdates('Mapel_TP', mapelTPObj);
          addCollectionUpdates('Nilai_TP', nilaiTPObj);
          addCollectionUpdates('Jurnal', jurnalObj);
          addCollectionUpdates('Catatan', catatanObj);
          addCollectionUpdates('Dokumen', dokumenObj);
          addCollectionUpdates('Jadwal', jadwalObj);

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

        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'BACKUP_RESTORE_COMMITTED',
          workspaceId: workspaceIdForClass(classId),
          targetEntity: 'class_backup',
          targetId: `${classId}_${academicYear}`,
          status: 'success',
          details: { classId, academicYear, mode }
        });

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

      try {
        await assertWritableAcademicYear(parsed.data.academicYear, auth.session?.role);
      } catch (lockErr) {
        if (lockErr instanceof DalError) throw lockErr;
        return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${parsed.data.academicYear} telah dikunci/ditutup.`, undefined, 403);
      }

      await saveSchoolSettingsDAL(parsed.data.settings, parsed.data.classId, parsed.data.academicYear);

      if (
        process.env.NODE_ENV !== 'test' &&
        parsed.data.settings.wali_kelas?.trim() &&
        auth.session &&
        auth.session.role === 'guru_kelas' &&
        auth.session.assignedClass === parsed.data.classId
      ) {
        try {
          const session = auth.session;
          const newName = parsed.data.settings.wali_kelas.trim();
          let changed = false;
          await dalTransactionAdministrative<UserSession[] | Record<string, UserSession>>('accounts/users', (current) => {
            const list = !current
              ? []
              : Array.isArray(current)
              ? current.filter(Boolean)
              : Object.values(current).filter(Boolean);
            if (list.length === 0) return current ?? undefined;
            return list.map((acc) => {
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
          });
          if (changed) {
            invalidateAccountsCache();
          }
        } catch (syncNameErr) {
          console.warn('[Settings API] Gagal menyinkronkan nama profil guru ke akun:', syncNameErr);
        }
      }

      await logAuditEvent({
        requestId: getOrGenerateCorrelationId(request),
        actorUid: auth.session?.uid || 'unknown',
        actorName: auth.session?.name || 'Unknown',
        actorRole: auth.session?.role || 'guru_kelas',
        action: 'SETTINGS_UPDATE',
        workspaceId: workspaceIdForClass(parsed.data.classId),
        targetEntity: 'school_settings',
        targetId: `${parsed.data.classId}_${parsed.data.academicYear}`,
        status: 'success'
      });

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
