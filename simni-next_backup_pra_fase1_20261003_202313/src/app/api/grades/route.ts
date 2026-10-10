import { NextRequest } from 'next/server';
import { 
  getLearningObjectivesDAL, saveLearningObjectiveDAL, deleteLearningObjectiveDAL,
  getGradesDAL, saveGradeDAL, saveBatchGradesDAL 
} from '@/lib/dal/grades-dal';
import { LearningObjectiveSchema, GradeSchema, BatchGradeUpdateSchema } from '@/lib/validations/grade-schema';
import { ClassIdSchema } from '@/lib/validations/common-schema';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { requireAuth } from '@/lib/auth/server-session';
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
    const type = searchParams.get('type') || 'grades';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca nilai kelas ${classIdParsed.data}.`, undefined, 403);
    }

    if (type === 'objectives') {
      const data = await getLearningObjectivesDAL(classIdParsed.data, academicYear);
      return apiSuccess(data);
    }

    const data = await getGradesDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err) {
    return apiError('Gagal memuat data nilai dari server.', err);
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

    if (action === 'save_objective') {
      const parsed = LearningObjectiveSchema.safeParse(body.objective);
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!parsed.success || !classIdParsed.success) {
        return apiError('Data Tujuan Pembelajaran (TP) tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola TP di kelas ${classIdParsed.data}.`, undefined, 403);
      }
      if (auth.session?.role === 'guru_mapel' && auth.session.subject && parsed.data.mapel !== auth.session.subject) {
        return apiError(`Akses ditolak: Guru mapel hanya diizinkan mengelola TP mata pelajaran ${auth.session.subject}.`, undefined, 403);
      }
      await saveLearningObjectiveDAL(parsed.data, classIdParsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    if (action === 'delete_objective') {
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!classIdParsed.success || !body.tpId) {
        return apiError('Data penghapusan TP tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus TP di kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await deleteLearningObjectiveDAL(body.tpId, classIdParsed.data, body.academicYear);
      return apiSuccess({ deleted: true });
    }

    if (action === 'save_grade') {
      const parsed = GradeSchema.safeParse(body.grade);
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!parsed.success || !classIdParsed.success) {
        return apiError('Data nilai siswa tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola nilai di kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await saveGradeDAL(parsed.data, classIdParsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    if (action === 'batch_grades') {
      const parsed = BatchGradeUpdateSchema.safeParse(body);
      if (!parsed.success) {
        return apiError('Data batch nilai siswa tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, parsed.data.classId)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola nilai di kelas ${parsed.data.classId}.`, undefined, 403);
      }
      await saveBatchGradesDAL(parsed.data.grades, parsed.data.classId, parsed.data.academicYear);
      return apiSuccess({ savedCount: parsed.data.grades.length });
    }

    return apiError(`Aksi '${action}' tidak dikenali.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses penyimpanan data nilai.', err);
  }
}
