import { NextRequest } from 'next/server';
import { 
  getJournalEntriesDAL, saveJournalEntryDAL, 
  getScheduleDAL, saveScheduleDAL 
} from '@/lib/dal/journal-dal';
import { JournalEntrySchema, ScheduleSlotSchema } from '@/lib/validations/journal-schema';
import { ClassIdSchema } from '@/lib/validations/common-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { canAccessClass } from '@/lib/auth/access-policy';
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
    const academicYear = searchParams.get('academicYear') || '2026-2027';
    const type = searchParams.get('type') || 'journal';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data kelas ${classIdParsed.data}.`, undefined, 403);
    }

    if (type === 'schedule') {
      const data = await getScheduleDAL(classIdParsed.data, academicYear);
      return apiSuccess(data);
    }

    const data = await getJournalEntriesDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err) {
    return apiError('Gagal mengambil data jurnal/jadwal.', err);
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

    if (action === 'save_entry') {
      const parsed = JournalEntrySchema.safeParse(body.entry);
      if (!parsed.success) {
        return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
      }
      if (!canAccessClass(auth.session, parsed.data.Kelas)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jurnal di kelas ${parsed.data.Kelas}.`, undefined, 403);
      }
      await saveJournalEntryDAL(parsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    if (action === 'save_schedule') {
      const scheduleSchema = z.record(z.string(), ScheduleSlotSchema);
      const parsed = scheduleSchema.safeParse(body.schedule);
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!parsed.success || !classIdParsed.success) {
        return apiError('Data jadwal tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jadwal di kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await saveScheduleDAL(parsed.data, classIdParsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    return apiError(`Action '${action}' tidak dikenal.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses jurnal.', err);
  }
}
