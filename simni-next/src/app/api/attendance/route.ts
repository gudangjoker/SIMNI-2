import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { withIdempotency } from '@/lib/security/idempotency';
import { canWriteClass, canReadClass } from '@/lib/auth/access-policy';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { dalGet, dalUpdate, DalError } from '@/lib/dal/core';
import { getStudentsDAL } from '@/lib/dal/students-dal';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';

export const dynamic = 'force-dynamic';

const RecordSchema = z.object({
  Tanggal: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  NISN: z.string().regex(/^\d{10}$/),
  'Nama Lengkap': z.string().min(1).max(200),
  Status: z.enum(['Hadir', 'Sakit', 'Izin', 'Alpa']),
  Kelas: ClassIdSchema
}).strict();

const BodySchema = z.object({
  classId: ClassIdSchema,
  academicYear: AcademicYearParamSchema,
  records: z.array(RecordSchema).min(1).max(200)
}).strict();

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error || !auth.session) {
      return apiError(auth.error || 'Autentikasi gagal.', undefined, auth.status || 401);
    }
    const { searchParams } = new URL(request.url);
    const classId = ClassIdSchema.safeParse(searchParams.get('classId'));
    const year = AcademicYearParamSchema.safeParse(searchParams.get('academicYear'));
    if (!classId.success || !year.success) return apiError('Parameter tidak valid.', undefined, 400);
    if (!canReadClass(auth.session, classId.data)) {
      return apiError('Akses ditolak.', undefined, 403);
    }
    const data = await dalGet<Record<string, unknown>>('Presensi', classId.data, year.data);
    return apiSuccess(data || {});
  } catch (err) {
    if (err instanceof DalError) return apiError('Penyimpanan sementara tidak tersedia.', undefined, 503);
    return apiError('Gagal memuat presensi.', err);
  }
}

export async function POST(request: NextRequest) {
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request);
  if (auth.error || !auth.session) {
    return apiError(auth.error || 'Autentikasi gagal.', undefined, auth.status || 401);
  }
  const session = auth.session;

  return withIdempotency(request, session.uid, async () => {
    try {
      const raw = await request.json().catch(() => null);
      const parsed = BodySchema.safeParse(raw);
      if (!parsed.success) {
        return apiError('Data presensi tidak valid: ' + parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }
      const { classId, academicYear, records } = parsed.data;

      if (!canWriteClass(session, classId, { category: 'attendance' })) {
        return apiError('Akses ditolak: tidak berwenang mencatat presensi kelas ini.', undefined, 403);
      }

      try {
        await assertWritableAcademicYear(academicYear, session.role);
      } catch (lockErr) {
        if (lockErr instanceof DalError) throw lockErr;
        return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
      }

      // Validasi bisnis: setiap NISN harus siswa kelas tersebut, dan Kelas record harus sama dengan classId
      const students = await getStudentsDAL(classId, academicYear);
      for (const r of records) {
        if (r.Kelas !== classId) {
          return apiError(`Record NISN ${r.NISN} memiliki kelas yang tidak sesuai.`, undefined, 400);
        }
        if (!students[r.NISN]) {
          return apiError(`NISN ${r.NISN} bukan siswa kelas ${classId}.`, undefined, 400);
        }
      }

      const updates: Record<string, unknown> = {};
      for (const r of records) {
        updates[`Presensi/${r.Tanggal}_${r.NISN}`] = r;
      }
      await dalUpdate(updates, classId, academicYear);

      await logAuditEvent({
        requestId: getOrGenerateCorrelationId(request),
        actorUid: session.uid,
        actorName: session.name,
        actorRole: session.role,
        action: 'ATTENDANCE_UPDATE',
        workspaceId: workspaceIdForClass(classId),
        status: 'success',
        details: { count: records.length, classId, academicYear }
      });

      return apiSuccess({ savedCount: records.length });
    } catch (err) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      return apiError('Gagal menyimpan presensi.', err);
    }
  });
}
