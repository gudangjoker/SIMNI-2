import { NextRequest } from 'next/server';
import { getStudentsDAL, saveStudentDAL, deleteStudentDAL } from '@/lib/dal/students-dal';
import { DalError } from '@/lib/dal/core';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { StudentSchema } from '@/lib/validations/student-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { requireAuth } from '@/lib/auth/server-session';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { toSafeStudentMapDTO, toSafeStudentDTO } from '@/lib/security/dto';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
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
    const classIdRaw = searchParams.get('classId');
    const academicYearRaw = searchParams.get('academicYear') || '2026-2027';

    const classIdResult = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdResult.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    const yearResult = AcademicYearParamSchema.safeParse(academicYearRaw);
    if (!yearResult.success) {
      return apiError('Parameter academicYear tidak valid (format: YYYY-YYYY).', undefined, 400);
    }

    if (!canReadClass(auth.session, classIdResult.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data kelas ${classIdResult.data}.`, undefined, 403);
    }

    const students = await getStudentsDAL(classIdResult.data, yearResult.data);
    return apiSuccess(toSafeStudentMapDTO(students));
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', err, 503);
    }
    return apiError('Gagal memuat data siswa. Silakan coba kembali.', err, 500);
  }
}

export async function POST(request: NextRequest) {
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request, ['superuser', 'operator', 'guru_kelas']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  const requestId = getOrGenerateCorrelationId(request);

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const payloadSchema = z.object({
        student: StudentSchema,
        academicYear: AcademicYearParamSchema
      });

      const parsed = payloadSchema.safeParse(body);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map((i) => i.message).join(', '), undefined, 400);
      }

      const targetClass = parsed.data.student.Kelas;
      const wsId = workspaceIdForClass(targetClass);

      if (!canWriteClass(auth.session, targetClass, { category: 'students' })) {
        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'STUDENT_UPDATE',
          workspaceId: wsId,
          targetEntity: 'student',
          targetId: parsed.data.student.NISN,
          status: 'failure',
          details: { error: 'Unauthorized class write attempt', targetClass }
        });
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola data kelas ${targetClass}.`, undefined, 403);
      }

      try {
        await assertWritableAcademicYear(parsed.data.academicYear, auth.session?.role);
      } catch (lockErr) {
        if (lockErr instanceof DalError) throw lockErr;
        return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${parsed.data.academicYear} telah dikunci/ditutup.`, undefined, 403);
      }

      const ok = await saveStudentDAL(parsed.data.student, parsed.data.academicYear);

      await logAuditEvent({
        requestId,
        actorUid: auth.session?.uid || 'unknown',
        actorName: auth.session?.name || 'Unknown',
        actorRole: auth.session?.role || 'guru_kelas',
        action: 'STUDENT_UPDATE',
        workspaceId: wsId,
        targetEntity: 'student',
        targetId: parsed.data.student.NISN,
        status: 'success',
        details: { academicYear: parsed.data.academicYear }
      });

      return apiSuccess(toSafeStudentDTO(parsed.data.student), 200, { success: ok });
    } catch (err: unknown) {
      if (err instanceof Error && err.message.startsWith('CONFLICT_VERSION')) {
        return apiError(err.message.replace('CONFLICT_VERSION: ', ''), undefined, 409);
      }
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', err, 503);
      }
      return apiError('Gagal menyimpan data siswa ke database.', err, 500);
    }
  });
}

export async function DELETE(request: NextRequest) {
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request, ['superuser', 'operator', 'guru_kelas']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 403);
  }

  const requestId = getOrGenerateCorrelationId(request);

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const deleteSchema = z.object({
        nisn: z.string().regex(/^\d{10}$/),
        classId: ClassIdSchema,
        academicYear: AcademicYearParamSchema
      });

      const parsed = deleteSchema.safeParse(body);
      if (!parsed.success) {
        return apiError('Data penghapusan siswa tidak valid.', undefined, 400);
      }

      const targetClass = parsed.data.classId;
      const wsId = workspaceIdForClass(targetClass);

      if (!canWriteClass(auth.session, targetClass, { category: 'students' })) {
        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'STUDENT_DELETE',
          workspaceId: wsId,
          targetEntity: 'student',
          targetId: parsed.data.nisn,
          status: 'failure',
          details: { error: 'Unauthorized class delete attempt', targetClass }
        });
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus siswa di kelas ${targetClass}.`, undefined, 403);
      }

      try {
        await assertWritableAcademicYear(parsed.data.academicYear, auth.session?.role);
      } catch (lockErr) {
        if (lockErr instanceof DalError) throw lockErr;
        return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${parsed.data.academicYear} telah dikunci/ditutup.`, undefined, 403);
      }

      const ok = await deleteStudentDAL(parsed.data.nisn, parsed.data.classId, parsed.data.academicYear);

      await logAuditEvent({
        requestId,
        actorUid: auth.session?.uid || 'unknown',
        actorName: auth.session?.name || 'Unknown',
        actorRole: auth.session?.role || 'guru_kelas',
        action: 'STUDENT_DELETE',
        workspaceId: wsId,
        targetEntity: 'student',
        targetId: parsed.data.nisn,
        status: 'success',
        details: { academicYear: parsed.data.academicYear }
      });

      return apiSuccess({ deleted: ok });
    } catch (err: unknown) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', err, 503);
      }
      return apiError('Gagal menghapus siswa.', err, 500);
    }
  });
}
