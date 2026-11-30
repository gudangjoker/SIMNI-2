import { NextRequest } from 'next/server';
import { 
  getLearningObjectivesDAL, saveLearningObjectiveDAL, deleteLearningObjectiveDAL,
  getGradesDAL, saveGradeDAL, saveBatchGradesDAL 
} from '@/lib/dal/grades-dal';
import { LearningObjectiveSchema, GradeSchema, BatchGradeUpdateSchema } from '@/lib/validations/grade-schema';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { requireAuth } from '@/lib/auth/server-session';
import { canReadClass, canWriteClass } from '@/lib/auth/access-policy';
import { DalError } from '@/lib/dal/core';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_BATCH_GRADES_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';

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
    const type = searchParams.get('type') || 'grades';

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
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca nilai kelas ${classIdParsed.data}.`, undefined, 403);
    }

    const isSubjectAllowedForSession = (mapel?: string) => {
      if (auth.session?.role !== 'guru_mapel' || !auth.session.subject) return true;
      if (!mapel) return false;
      return normalizeSubject(mapel) === normalizeSubject(auth.session.subject);
    };

    if (type === 'objectives') {
      const data = await getLearningObjectivesDAL(classIdParsed.data, academicYear);
      if (auth.session?.role === 'guru_mapel' && auth.session.subject) {
        const filtered = Object.fromEntries(
          Object.entries(data).filter(([, tp]) => isSubjectAllowedForSession(tp.mapel))
        );
        return apiSuccess(filtered);
      }
      return apiSuccess(data);
    }

    const data = await getGradesDAL(classIdParsed.data, academicYear);
    if (auth.session?.role === 'guru_mapel' && auth.session.subject) {
      const filtered = Object.fromEntries(
        Object.entries(data).filter(([, grade]) => isSubjectAllowedForSession(grade.mapel))
      );
      return apiSuccess(filtered);
    }
    return apiSuccess(data);
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal memuat data nilai dari server.', err);
  }
}

export async function POST(request: NextRequest) {
  // Allow up to 2 MB for batch_grades, 1 MB for other operations
  const sizeError = checkContentLength(request, MAX_BATCH_GRADES_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(request);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 401);
  }

  const requestId = getOrGenerateCorrelationId(request);

  return await withIdempotency(request, auth.session?.uid || 'system', async () => {
    try {
      const body = await request.json();
      const action = body.action;

      if (action === 'save_objective') {
        const parsed = LearningObjectiveSchema.safeParse(body.objective);
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !classIdParsed.success || !yearParsed.success) {
          return apiError('Data Tujuan Pembelajaran (TP) atau tahun ajaran tidak valid.', undefined, 400);
        }

        const classId = classIdParsed.data;
        const wsId = workspaceIdForClass(classId);

        if (!canWriteClass(auth.session, classId, { category: 'grades', subject: parsed.data.mapel })) {
          await logAuditEvent({
            requestId,
            actorUid: auth.session?.uid || 'unknown',
            actorName: auth.session?.name || 'Unknown',
            actorRole: auth.session?.role || 'guru_mapel',
            action: 'GRADE_UPDATE',
            workspaceId: wsId,
            status: 'failure',
            details: { reason: 'Unauthorized TP write for subject', mapel: parsed.data.mapel, classId }
          });
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola TP mata pelajaran ${parsed.data.mapel} di kelas ${classId}.`, undefined, 403);
        }

        if (auth.session?.role === 'guru_mapel') {
          if (!auth.session.subject || normalizeSubject(parsed.data.mapel) !== normalizeSubject(auth.session.subject)) {
            return apiError(`Akses ditolak: Mata pelajaran TP tidak sesuai dengan penugasan Anda.`, undefined, 403);
          }
          const existingObjectives = await getLearningObjectivesDAL(classId, yearParsed.data);
          const existingTp = existingObjectives[parsed.data.ID_mapel];
          if (existingTp && (!existingTp.mapel || normalizeSubject(existingTp.mapel) !== normalizeSubject(auth.session.subject))) {
            return apiError(`Akses ditolak: TP '${parsed.data.ID_mapel}' milik mata pelajaran lain (${existingTp.mapel}).`, undefined, 403);
          }
        }

        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }

        await saveLearningObjectiveDAL(parsed.data, classId, yearParsed.data);
        return apiSuccess(parsed.data);
      }

      if (action === 'delete_objective') {
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        const tpIdValid = typeof body.tpId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(body.tpId);
        if (!classIdParsed.success || !tpIdValid || !yearParsed.success) {
          return apiError('Data penghapusan TP tidak valid.', undefined, 400);
        }

        const classId = classIdParsed.data;
        const objectives = await getLearningObjectivesDAL(classId, yearParsed.data);
        const existingTp = objectives[body.tpId] || Object.values(objectives).find((o) => o.ID_mapel === body.tpId || o.kode_tp === body.tpId);
        if (!existingTp && auth.session?.role === 'guru_mapel') {
          return apiError('Tujuan Pembelajaran (TP) tidak ditemukan.', undefined, 404);
        }
        const tpMapel = existingTp?.mapel;

        if (!canWriteClass(auth.session, classId, { category: 'grades', subject: tpMapel })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus TP untuk mata pelajaran ${tpMapel || ''} di kelas ${classId}.`, undefined, 403);
        }

        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }

        await deleteLearningObjectiveDAL(body.tpId, classId, yearParsed.data);
        return apiSuccess({ deleted: true });
      }

      if (action === 'save_grade') {
        const parsed = GradeSchema.safeParse(body.grade);
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !classIdParsed.success || !yearParsed.success) {
          return apiError('Data nilai siswa atau tahun ajaran tidak valid.', undefined, 400);
        }

        const classId = classIdParsed.data;
        if (parsed.data.Kelas !== classId) {
          return apiError('Kelas pada data nilai tidak cocok dengan parameter classId.', undefined, 400);
        }
        const wsId = workspaceIdForClass(classId);

        if (!canWriteClass(auth.session, classId, { category: 'grades', subject: parsed.data.mapel })) {
          await logAuditEvent({
            requestId,
            actorUid: auth.session?.uid || 'unknown',
            actorName: auth.session?.name || 'Unknown',
            actorRole: auth.session?.role || 'guru_mapel',
            action: 'GRADE_UPDATE',
            workspaceId: wsId,
            targetEntity: 'grade',
            targetId: parsed.data.NISN,
            status: 'failure',
            details: { reason: 'Unauthorized grade write for subject', mapel: parsed.data.mapel, classId }
          });
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola nilai mata pelajaran ${parsed.data.mapel} di kelas ${classId}.`, undefined, 403);
        }

        if (auth.session?.role === 'guru_mapel') {
          if (!auth.session.subject || normalizeSubject(parsed.data.mapel) !== normalizeSubject(auth.session.subject)) {
            return apiError(`Akses ditolak: Anda hanya berwenang mengelola nilai mata pelajaran ${auth.session.subject || ''}.`, undefined, 403);
          }
          const existingObjectives = await getLearningObjectivesDAL(classId, yearParsed.data);
          const targetTp =
            existingObjectives[parsed.data.learningObjectiveId] ||
            Object.values(existingObjectives).find(
              (o) => o.ID_mapel === parsed.data.learningObjectiveId || o.kode_tp === parsed.data.learningObjectiveId
            );
          if (targetTp && (!targetTp.mapel || normalizeSubject(targetTp.mapel) !== normalizeSubject(auth.session.subject))) {
            return apiError(
              `Akses ditolak: Tujuan Pembelajaran '${parsed.data.learningObjectiveId}' milik mata pelajaran ${targetTp.mapel}.`,
              undefined,
              403
            );
          }
        }

        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }

        await saveGradeDAL(parsed.data, classId, yearParsed.data);

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_mapel',
          action: 'GRADE_UPDATE',
          workspaceId: wsId,
          targetEntity: 'grade',
          targetId: parsed.data.NISN,
          status: 'success',
          details: { mapel: parsed.data.mapel, classId, academicYear: yearParsed.data }
        });

        return apiSuccess(parsed.data);
      }

      if (action === 'batch_grades') {
        const parsed = BatchGradeUpdateSchema.safeParse(body);
        if (!parsed.success) {
          return apiError('Data batch nilai siswa tidak valid.', undefined, 400);
        }

        const classId = parsed.data.classId;
        const wsId = workspaceIdForClass(classId);

        if (parsed.data.grades.length > 500) {
          return apiError('Jumlah item nilai dalam satu batch maksimal 500.', undefined, 400);
        }

        const existingObjectives =
          auth.session?.role === 'guru_mapel'
            ? await getLearningObjectivesDAL(classId, parsed.data.academicYear)
            : null;

        // Periksa SETIAP item nilai terhadap kelas dan wewenang mapel pengguna
        for (const item of parsed.data.grades) {
          if (item.Kelas !== classId) {
            return apiError('Kelas pada item nilai dalam batch tidak cocok dengan parameter classId.', undefined, 400);
          }
          if (!canWriteClass(auth.session, classId, { category: 'grades', subject: item.mapel })) {
            await logAuditEvent({
              requestId,
              actorUid: auth.session?.uid || 'unknown',
              actorName: auth.session?.name || 'Unknown',
              actorRole: auth.session?.role || 'guru_mapel',
              action: 'GRADE_BATCH_UPDATE',
              workspaceId: wsId,
              status: 'failure',
              details: { reason: 'Unauthorized grade item in batch', mapel: item.mapel, classId }
            });
            return apiError(`Akses ditolak: Anda tidak berwenang menulis nilai untuk mata pelajaran ${item.mapel} di kelas ${classId}.`, undefined, 403);
          }
          if (auth.session?.role === 'guru_mapel' && existingObjectives) {
            if (!auth.session.subject || normalizeSubject(item.mapel) !== normalizeSubject(auth.session.subject)) {
              return apiError(`Akses ditolak: Anda hanya berwenang menulis nilai untuk mata pelajaran ${auth.session.subject || ''}.`, undefined, 403);
            }
            const targetTp =
              existingObjectives[item.learningObjectiveId] ||
              Object.values(existingObjectives).find(
                (o) => o.ID_mapel === item.learningObjectiveId || o.kode_tp === item.learningObjectiveId
              );
            if (targetTp && (!targetTp.mapel || normalizeSubject(targetTp.mapel) !== normalizeSubject(auth.session.subject))) {
              return apiError(
                `Akses ditolak: Tujuan Pembelajaran '${item.learningObjectiveId}' milik mata pelajaran ${targetTp.mapel}.`,
                undefined,
                403
              );
            }
          }
        }

        try {
          await assertWritableAcademicYear(parsed.data.academicYear, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${parsed.data.academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        await saveBatchGradesDAL(parsed.data.grades, classId, parsed.data.academicYear);

        await logAuditEvent({
          requestId,
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_mapel',
          action: 'GRADE_BATCH_UPDATE',
          workspaceId: wsId,
          status: 'success',
          details: { count: parsed.data.grades.length, classId, academicYear: parsed.data.academicYear }
        });

        return apiSuccess({ savedCount: parsed.data.grades.length });
      }

      return apiError(`Aksi '${action}' tidak dikenali.`, undefined, 400);
    } catch (err: unknown) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Konflik versi data') || msg.includes('409') || msg.startsWith('CONFLICT_VERSION')) {
        return apiError(msg, undefined, 409);
      }
      return apiError('Gagal memproses penyimpanan data nilai.', err);
    }
  });
}
