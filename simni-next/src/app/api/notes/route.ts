import { NextRequest } from 'next/server';
import { getNotesDAL, saveNoteDAL, deleteNoteDAL } from '@/lib/dal/notes-dal';
import { NoteSchema } from '@/lib/validations/note-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { DalError } from '@/lib/dal/core';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';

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

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    const yearParsed = AcademicYearParamSchema.safeParse(academicYearRaw);
    if (!yearParsed.success) {
      return apiError('Parameter academicYear tidak valid (format: YYYY-YYYY).', undefined, 400);
    }
    const academicYear = yearParsed.data;

    if (auth.session?.role === 'guru_mapel' || auth.session?.role === 'operator' || !canReadClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca catatan kelas ${classIdParsed.data}.`, undefined, 403);
    }

    const data = await getNotesDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal mengambil catatan.', err);
  }
}

export async function POST(request: NextRequest) {
  const sizeError = checkContentLength(request, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 401);
  }

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const action = body.action;

      if (action === 'save_note') {
        const parsed = NoteSchema.safeParse(body.note);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !yearParsed.success) {
          return apiError(
            parsed.success ? 'Parameter academicYear tidak valid.' : parsed.error.issues.map(i => i.message).join(', '),
            undefined,
            400
          );
        }
        if (!canWriteClass(auth.session, parsed.data.Kelas, { category: 'notes' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola catatan di kelas ${parsed.data.Kelas}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await saveNoteDAL(parsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'NOTE_UPDATE',
          workspaceId: workspaceIdForClass(parsed.data.Kelas),
          targetEntity: 'note',
          targetId: `${parsed.data.Tanggal}_${parsed.data.NISN}`,
          status: 'success'
        });
        return apiSuccess(parsed.data);
      }

      if (action === 'delete_note') {
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        const noteKeyValid = typeof body.noteKey === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(body.noteKey);
        if (!classIdParsed.success || !noteKeyValid || !yearParsed.success) {
          return apiError('Data penghapusan catatan atau tahun ajaran tidak valid.', undefined, 400);
        }
        if (!canWriteClass(auth.session, classIdParsed.data, { category: 'notes' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus catatan di kelas ${classIdParsed.data}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await deleteNoteDAL(body.noteKey, classIdParsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'NOTE_UPDATE',
          workspaceId: workspaceIdForClass(classIdParsed.data),
          targetEntity: 'note_delete',
          targetId: body.noteKey,
          status: 'success'
        });
        return apiSuccess({ deletedKey: body.noteKey });
      }

      return apiError(`Action '${action}' tidak dikenal.`, undefined, 400);
    } catch (err: unknown) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Konflik versi data') || msg.includes('409') || msg.startsWith('CONFLICT_VERSION')) {
        return apiError(msg, undefined, 409);
      }
      return apiError('Gagal memproses catatan.', err);
    }
  });
}
