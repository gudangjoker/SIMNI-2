import { NextRequest } from 'next/server';
import { 
  getJournalEntriesDAL, saveJournalEntryDAL, 
  getScheduleDAL, saveScheduleDAL 
} from '@/lib/dal/journal-dal';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { JournalEntrySchema, ScheduleSlotSchema } from '@/lib/validations/journal-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { DalError, dalSet, dalRemove } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

function normalizeSubject(s: string): string {
  const upper = s.trim().toUpperCase();
  return upper === 'PENDIDIKAN AGAMA ISLAM' ? 'PAI' : upper;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const { searchParams } = new URL(request.url);
    const classIdRaw = searchParams.get('classId');
    const academicYearRaw = searchParams.get('academicYear') || '2026-2027';
    const type = searchParams.get('type') || 'journal';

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
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data kelas ${classIdParsed.data}.`, undefined, 403);
    }

    if (type === 'schedule') {
      const data = await getScheduleDAL(classIdParsed.data, academicYear);
      return apiSuccess(data);
    }

    const data = await getJournalEntriesDAL(classIdParsed.data, academicYear);
    if (auth.session?.role === 'guru_mapel' && auth.session.subject) {
      const targetSubj = normalizeSubject(auth.session.subject);
      const filtered = Object.fromEntries(
        Object.entries(data).filter(([, entry]) => entry.Mapel && normalizeSubject(entry.Mapel) === targetSubj)
      );
      return apiSuccess(filtered);
    }
    return apiSuccess(data);
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal mengambil data jurnal/jadwal.', err);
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

  return await withIdempotency(request, session.uid, async () => {
    try {
      const body = await request.json();
      const action = body.action;

      if (action === 'save_entry') {
        const parsed = JournalEntrySchema.safeParse(body.entry);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !yearParsed.success) {
          return apiError(
            parsed.success ? 'Parameter academicYear tidak valid.' : parsed.error.issues.map(i => i.message).join(', '),
            undefined,
            400
          );
        }
        if (!canWriteClass(session, parsed.data.Kelas, { category: 'journal', subject: parsed.data.Mapel })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jurnal di kelas ${parsed.data.Kelas}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await saveJournalEntryDAL(parsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'JOURNAL_UPDATE',
          workspaceId: workspaceIdForClass(parsed.data.Kelas),
          status: 'success',
          details: { action: 'save_entry', tanggal: parsed.data.Tanggal, jam: parsed.data.Jam_Ke, mapel: parsed.data.Mapel }
        });
        return apiSuccess(parsed.data);
      }

      if (action === 'delete_entry') {
        const DeleteEntrySchema = z.object({
          action: z.literal('delete_entry'),
          id: z.string().regex(/^[a-zA-Z0-9_ -]{1,120}$/, 'Format id jurnal tidak valid'),
          classId: ClassIdSchema,
          academicYear: AcademicYearParamSchema
        }).strict();

        const parsed = DeleteEntrySchema.safeParse(body);
        if (!parsed.success) {
          return apiError('Data hapus jurnal tidak valid: ' + parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
        }

        const { id, classId, academicYear } = parsed.data;
        if (session.role === 'guru_mapel') {
          const entries = await getJournalEntriesDAL(classId, academicYear);
          const existingEntry = entries[id];
          if (!existingEntry) {
            return apiError('Entri jurnal tidak ditemukan.', undefined, 404);
          }
          if (!canWriteClass(session, classId, { category: 'journal', subject: existingEntry.Mapel })) {
            return apiError(`Akses ditolak: Anda hanya berwenang menghapus jurnal mata pelajaran Anda di kelas ${classId}.`, undefined, 403);
          }
        } else if (!canWriteClass(session, classId, { category: 'journal' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jurnal di kelas ${classId}.`, undefined, 403);
        }

        try {
          await assertWritableAcademicYear(academicYear, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        await dalRemove(`Jurnal/${id}`, classId, academicYear);

        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'JOURNAL_UPDATE',
          workspaceId: workspaceIdForClass(classId),
          status: 'success',
          details: { action: 'delete_entry', id, classId, academicYear }
        });

        return apiSuccess({ deletedId: id });
      }

      if (action === 'save_slot') {
        const SlotSchema = z.object({
          Hari: z.enum(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']),
          Jam_Ke: z.string().min(1).max(50),
          Mapel: z.string().min(1).max(100),
          Kelas: ClassIdSchema
        }).strict();

        const SaveSlotSchema = z.object({
          action: z.literal('save_slot'),
          key: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Format key jadwal tidak valid'),
          slot: SlotSchema,
          classId: ClassIdSchema,
          academicYear: AcademicYearParamSchema
        }).strict();

        const parsed = SaveSlotSchema.safeParse(body);
        if (!parsed.success) {
          return apiError('Data jadwal slot tidak valid: ' + parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
        }

        const { key, slot, classId, academicYear } = parsed.data;
        if (slot.Kelas !== classId) {
          return apiError('Kelas pada slot jadwal tidak cocok dengan parameter classId.', undefined, 400);
        }
        if (!canWriteClass(session, classId, { category: 'journal', subject: slot.Mapel })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jadwal di kelas ${classId}.`, undefined, 403);
        }
        if (session.role === 'guru_mapel') {
          if (!session.subject || normalizeSubject(slot.Mapel) !== normalizeSubject(session.subject)) {
            return apiError(`Akses ditolak: Anda hanya berwenang mengisi jadwal mata pelajaran ${session.subject || ''}.`, undefined, 403);
          }
          const existingSchedule = await getScheduleDAL(classId, academicYear);
          const existingSlot = existingSchedule[key];
          if (existingSlot && existingSlot.Mapel && normalizeSubject(existingSlot.Mapel) !== normalizeSubject(session.subject)) {
            return apiError(
              `Akses ditolak: Slot jadwal '${key}' sudah diisi oleh mata pelajaran lain (${existingSlot.Mapel}).`,
              undefined,
              403
            );
          }
        }

        try {
          await assertWritableAcademicYear(academicYear, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        await dalSet(`Jadwal/${key}`, slot, classId, academicYear);

        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'JOURNAL_UPDATE',
          workspaceId: workspaceIdForClass(classId),
          status: 'success',
          details: { action: 'save_slot', key, classId, academicYear }
        });

        return apiSuccess({ key, slot });
      }

      if (action === 'save_schedule') {
        if (session.role === 'guru_mapel') {
          return apiError('Akses ditolak: Guru mapel tidak berwenang menimpa seluruh jadwal kelas.', undefined, 403);
        }
        const scheduleSchema = z.record(z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'Key jadwal tidak valid'), ScheduleSlotSchema);
        const parsed = scheduleSchema.safeParse(body.schedule);
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !classIdParsed.success || !yearParsed.success) {
          return apiError('Data jadwal atau tahun ajaran tidak valid.', undefined, 400);
        }
        for (const slot of Object.values(parsed.data)) {
          if (slot.Kelas !== classIdParsed.data) {
            return apiError('Kelas pada slot jadwal tidak cocok dengan parameter classId.', undefined, 400);
          }
        }
        if (!canWriteClass(session, classIdParsed.data, { category: 'journal' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola jadwal di kelas ${classIdParsed.data}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await saveScheduleDAL(parsed.data, classIdParsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'JOURNAL_UPDATE',
          workspaceId: workspaceIdForClass(classIdParsed.data),
          status: 'success',
          details: {
            action: 'save_schedule',
            classId: classIdParsed.data,
            academicYear: yearParsed.data,
            slotCount: Object.keys(parsed.data).length
          }
        });
        return apiSuccess(parsed.data);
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
      return apiError('Gagal memproses jurnal.', err);
    }
  });
}
