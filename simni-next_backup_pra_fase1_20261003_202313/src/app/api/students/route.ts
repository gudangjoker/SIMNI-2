import { NextRequest } from 'next/server';
import { getStudentsDAL, saveStudentDAL, deleteStudentDAL } from '@/lib/dal/students-dal';
import { StudentSchema } from '@/lib/validations/student-schema';
import { ClassIdSchema } from '@/lib/validations/common-schema';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { requireAuth } from '@/lib/auth/server-session';
import { toSafeStudentMapDTO, toSafeStudentDTO } from '@/lib/security/dto';
import { canAccessClass } from '@/lib/auth/access-policy';
import { checkAndRecordIdempotency } from '@/lib/security/idempotency';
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

    const classIdResult = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdResult.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, classIdResult.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data kelas ${classIdResult.data}.`, undefined, 403);
    }

    const students = await getStudentsDAL(classIdResult.data, academicYear);
    return apiSuccess(toSafeStudentMapDTO(students));
  } catch (err) {
    return apiError('Gagal memuat data siswa. Silakan coba kembali.', err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser', 'guru_kelas']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    // Idempotency Deduplication Check (Phase 5)
    const mutationId = request.headers.get('x-mutation-id');
    if (mutationId) {
      const idempotency = await checkAndRecordIdempotency(mutationId, auth.session?.uid);
      if (idempotency.alreadyProcessed) {
        return apiSuccess({ message: 'Mutasi telah diproses sebelumnya (idempotent).' }, 200, { idempotent: true });
      }
    }

    const body = await request.json();
    const payloadSchema = z.object({
      student: StudentSchema,
      academicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Format tahun ajaran harus YYYY-YYYY')
    });

    const parsed = payloadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
    }

    if (!canAccessClass(auth.session, parsed.data.student.Kelas)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola data kelas ${parsed.data.student.Kelas}.`, undefined, 403);
    }

    const ok = await saveStudentDAL(parsed.data.student, parsed.data.academicYear);
    return apiSuccess(toSafeStudentDTO(parsed.data.student), 200, { success: ok });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('CONFLICT_VERSION')) {
      return apiError(msg.replace('CONFLICT_VERSION: ', ''), undefined, 409);
    }
    return apiError('Gagal menyimpan data siswa ke database.', err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser', 'guru_kelas']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 403);
    }

    const body = await request.json();
    const deleteSchema = z.object({
      nisn: z.string().regex(/^\d{10}$/),
      classId: ClassIdSchema,
      academicYear: z.string().regex(/^\d{4}-\d{4}$/)
    });

    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Data penghapusan siswa tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, parsed.data.classId)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang menghapus siswa di kelas ${parsed.data.classId}.`, undefined, 403);
    }

    const ok = await deleteStudentDAL(parsed.data.nisn, parsed.data.classId, parsed.data.academicYear);
    return apiSuccess({ deleted: ok });
  } catch (err) {
    return apiError('Gagal menghapus siswa.', err);
  }
}
