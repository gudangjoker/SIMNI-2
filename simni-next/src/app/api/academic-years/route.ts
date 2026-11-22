import { NextRequest } from 'next/server';
import { getAcademicYearsDAL, saveAcademicYearDAL, getStudentEnrollmentsDAL } from '@/lib/dal/academic-year-dal';
import { getStudentsDAL } from '@/lib/dal/students-dal';
import { AcademicYearSchema } from '@/lib/validations/academic-year-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { DalError } from '@/lib/dal/core';
import { withIdempotency } from '@/lib/security/idempotency';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const { searchParams } = new URL(req.url);
    const studentNisn = searchParams.get('studentNisn');

    if (studentNisn) {
      // Validasi NISN tepat 10 digit
      if (!/^\d{10}$/.test(studentNisn)) {
        return apiError('Parameter studentNisn tidak valid (harus tepat 10 digit angka numerik).', undefined, 400);
      }

      // Pembatasan otorisasi riwayat pendaftaran siswa
      if (
        auth.session?.role !== 'superuser' &&
        auth.session?.role !== 'kepala_sekolah' &&
        auth.session?.role !== 'operator'
      ) {
        if (auth.session?.role === 'guru_kelas' && auth.session.assignedClass) {
          const requestedYear = searchParams.get('academicYear');
          let targetYear = '2026-2027';
          if (requestedYear && /^\d{4}-\d{4}$/.test(requestedYear)) {
            targetYear = requestedYear;
          } else {
            const yearsList = await getAcademicYearsDAL();
            const activeYear = yearsList.find((y) => y.status === 'active');
            targetYear = activeYear ? activeYear.name.replace(/\//g, '-') : '2024-2025';
          }
          const currentStudents = await getStudentsDAL(auth.session.assignedClass, targetYear);
          if (!currentStudents[studentNisn]) {
            return apiError('Akses ditolak: Siswa ini bukan anggota rombel kelas Anda.', undefined, 403);
          }
        } else {
          return apiError('Akses ditolak: Anda tidak memiliki izin untuk membaca riwayat pendaftaran siswa.', undefined, 403);
        }
      }

      const history = await getStudentEnrollmentsDAL(studentNisn);
      return apiSuccess(history);
    }

    const years = await getAcademicYearsDAL();
    return apiSuccess(years);
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal memuat data tahun ajaran.', err, 500);
  }
}

export async function POST(req: NextRequest) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  const auth = await requireAuth(req, ['superuser']);
  if (auth.error) {
    return apiError(auth.error, undefined, auth.status || 401);
  }

  const requestId = getOrGenerateCorrelationId(req);

  return await withIdempotency(req, auth.session?.uid || 'system', async () => {
    try {
      const body = await req.json();
      const parsed = AcademicYearSchema.safeParse(body);

      if (!parsed.success) {
        return apiError(
          'Format data tahun ajaran tidak valid.',
          parsed.error.issues.map((i) => i.message).join(', '),
          400
        );
      }

      const result = await saveAcademicYearDAL(parsed.data);
      if (!result.success) {
        return apiError(result.error || 'Gagal menyimpan tahun ajaran.', undefined, result.status || 500);
      }

      await logAuditEvent({
        requestId,
        actorUid: auth.session?.uid || 'unknown',
        actorName: auth.session?.name || 'Superuser',
        actorRole: 'superuser',
        action: 'ACADEMIC_YEAR_TRANSITION',
        workspaceId: 'ws_admin',
        targetEntity: 'academicYear',
        targetId: parsed.data.id,
        status: 'success',
        details: { academicYear: parsed.data.id, status: parsed.data.status }
      });

      return apiSuccess(result.data);
    } catch (err: unknown) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Konflik versi') || msg.includes('409') || msg.startsWith('CONFLICT_VERSION')) {
        return apiError(msg, undefined, 409);
      }
      return apiError('Gagal memproses tahun ajaran.', err, 500);
    }
  });
}
