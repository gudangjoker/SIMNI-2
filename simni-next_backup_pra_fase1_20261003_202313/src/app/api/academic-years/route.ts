import { NextRequest } from 'next/server';
import { getAcademicYearsDAL, saveAcademicYearDAL, getStudentEnrollmentsDAL } from '@/lib/dal/academic-year-dal';
import { AcademicYearSchema } from '@/lib/validations/academic-year-schema';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';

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
      const history = await getStudentEnrollmentsDAL(studentNisn);
      return apiSuccess(history);
    }

    const years = await getAcademicYearsDAL();
    return apiSuccess(years);
  } catch (err: unknown) {
    return apiError('Gagal memuat data tahun ajaran.', err, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, ['superuser']);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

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

    return apiSuccess(result.data);
  } catch (err: unknown) {
    return apiError('Gagal memproses tahun ajaran.', err, 500);
  }
}
