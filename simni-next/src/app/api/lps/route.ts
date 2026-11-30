import { NextRequest } from 'next/server';
import { 
  getLPSTemplatesDAL, saveLPSTemplateDAL, 
  getLPSReportsDAL, saveLPSReportDAL 
} from '@/lib/dal/lps-dal';
import { LPSTemplateSchema, LPSReportSchema } from '@/lib/validations/lps-schema';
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
    const type = searchParams.get('type') || 'reports';

    const classIdParsed = ClassIdSchema.safeParse(classIdRaw);
    if (!classIdParsed.success) {
      return apiError('Parameter classId tidak valid.', undefined, 400);
    }

    const yearParsed = AcademicYearParamSchema.safeParse(academicYearRaw);
    if (!yearParsed.success) {
      return apiError('Parameter academicYear tidak valid (format: YYYY-YYYY).', undefined, 400);
    }
    const academicYear = yearParsed.data;

    if (auth.session?.role === 'guru_mapel' || auth.session?.role === 'operator') {
      return apiError(
        'Akses ditolak: Laporan Perkembangan Siswa (LPS) bersifat rahasia wali kelas dan tidak dapat diakses oleh peran Anda.',
        undefined,
        403
      );
    }

    if (!canReadClass(auth.session, classIdParsed.data)) {
      return apiError(`Akses ditolak: Anda tidak memiliki wewenang untuk membaca data LPS kelas ${classIdParsed.data}.`, undefined, 403);
    }

    if (type === 'templates') {
      const data = await getLPSTemplatesDAL(classIdParsed.data, academicYear);
      return apiSuccess(data);
    }

    const data = await getLPSReportsDAL(classIdParsed.data, academicYear);
    return apiSuccess(data);
  } catch (err: unknown) {
    if (err instanceof DalError) {
      return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
    }
    return apiError('Gagal mengambil data LPS.', err);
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

      if (action === 'save_template') {
        const parsed = LPSTemplateSchema.safeParse(body.template);
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !classIdParsed.success || !yearParsed.success) {
          return apiError('Data template LPS atau tahun ajaran tidak valid.', undefined, 400);
        }
        if (!canWriteClass(auth.session, classIdParsed.data, { category: 'lps' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola template LPS kelas ${classIdParsed.data}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await saveLPSTemplateDAL(parsed.data, classIdParsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'LPS_UPDATE',
          workspaceId: workspaceIdForClass(classIdParsed.data),
          targetEntity: 'lps_template',
          targetId: `${parsed.data.reportType}_${yearParsed.data}`,
          status: 'success'
        });
        return apiSuccess(parsed.data);
      }

      if (action === 'save_report') {
        const parsed = LPSReportSchema.safeParse(body.report);
        const classIdParsed = ClassIdSchema.safeParse(body.classId);
        const yearParsed = AcademicYearParamSchema.safeParse(body.academicYear || '2026-2027');
        if (!parsed.success || !classIdParsed.success || !yearParsed.success) {
          return apiError('Data laporan LPS atau tahun ajaran tidak valid.', undefined, 400);
        }
        if (parsed.data.studentSnapshot.Kelas !== classIdParsed.data) {
          return apiError('Kelas pada snapshot siswa tidak cocok dengan kelas target laporan LPS.', undefined, 400);
        }
        if (!canWriteClass(auth.session, classIdParsed.data, { category: 'lps' })) {
          return apiError(`Akses ditolak: Anda tidak memiliki wewenang mengelola laporan LPS kelas ${classIdParsed.data}.`, undefined, 403);
        }
        try {
          await assertWritableAcademicYear(yearParsed.data, auth.session?.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${yearParsed.data} telah dikunci/ditutup.`, undefined, 403);
        }
        await saveLPSReportDAL(parsed.data, classIdParsed.data, yearParsed.data);
        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: auth.session?.uid || 'unknown',
          actorName: auth.session?.name || 'Unknown',
          actorRole: auth.session?.role || 'guru_kelas',
          action: 'LPS_UPDATE',
          workspaceId: workspaceIdForClass(classIdParsed.data),
          targetEntity: 'lps_report',
          targetId: parsed.data.id,
          status: 'success'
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
      return apiError('Gagal memproses LPS.', err);
    }
  });
}
