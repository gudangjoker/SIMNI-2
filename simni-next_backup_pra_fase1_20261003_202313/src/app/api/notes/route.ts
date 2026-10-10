import { NextRequest } from 'next/server';
import { getNotesDAL, saveNoteDAL, deleteNoteDAL } from '@/lib/dal/notes-dal';
import { NoteSchema } from '@/lib/validations/note-schema';
import { ClassIdSchema } from '@/lib/validations/common-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { canAccessClass } from '@/lib/auth/access-policy';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const { searchParams } = new URL(request.url);
    const classIdRaw = searchParams.get('classId');
    const academicYear = searchParams.get('academicYear') || '2026-2027';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca catatan kelas ${classIdParsed.data}.`, undefined, 403);
    }

    const data = await getNotesDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err) {
    return apiError('Gagal mengambil catatan.', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const body = await request.json();
    const action = body.action;

    if (action === 'save_note') {
      const parsed = NoteSchema.safeParse(body.note);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }
      if (!canAccessClass(auth.session, parsed.data.Kelas)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola catatan di kelas ${parsed.data.Kelas}.`, undefined, 403);
      }
      await saveNoteDAL(parsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    if (action === 'delete_note') {
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!classIdParsed.success || !body.noteKey) {
        return apiError('Data penghapusan catatan tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus catatan di kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await deleteNoteDAL(body.noteKey, classIdParsed.data, body.academicYear);
      return apiSuccess({ deletedKey: body.noteKey });
    }

    return apiError(`Action '${action}' tidak dikenal.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses catatan.', err);
  }
}
