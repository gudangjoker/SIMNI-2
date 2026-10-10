import { NextRequest } from 'next/server';
import { 
  getLPSTemplatesDAL, saveLPSTemplateDAL, 
  getLPSReportsDAL, saveLPSReportDAL 
} from '@/lib/dal/lps-dal';
import { LPSTemplateSchema, LPSReportSchema } from '@/lib/validations/lps-schema';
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
    const type = searchParams.get('type') || 'reports';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    if (!canAccessClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data LPS kelas ${classIdParsed.data}.`, undefined, 403);
    }

    if (type === 'templates') {
      const data = await getLPSTemplatesDAL(classIdParsed.data, academicYear);
      return apiSuccess(data);
    }

    const data = await getLPSReportsDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err) {
    return apiError('Gagal mengambil data LPS.', err);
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

    if (action === 'save_template') {
      const parsed = LPSTemplateSchema.safeParse(body.template);
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!parsed.success || !classIdParsed.success) {
        return apiError('Data template LPS tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola template LPS kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await saveLPSTemplateDAL(parsed.data, classIdParsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    if (action === 'save_report') {
      const parsed = LPSReportSchema.safeParse(body.report);
      const classIdParsed = ClassIdSchema.safeParse(body.classId);
      if (!parsed.success || !classIdParsed.success) {
        return apiError('Data laporan LPS tidak valid.', undefined, 400);
      }
      if (!canAccessClass(auth.session, classIdParsed.data)) {
        return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola laporan LPS kelas ${classIdParsed.data}.`, undefined, 403);
      }
      await saveLPSReportDAL(parsed.data, classIdParsed.data, body.academicYear);
      return apiSuccess(parsed.data);
    }

    return apiError(`Action '${action}' tidak dikenal.`, undefined, 400);
  } catch (err) {
    return apiError('Gagal memproses LPS.', err);
  }
}
