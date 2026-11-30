import { NextRequest } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { withIdempotency } from '@/lib/security/idempotency';
import { canWriteClass, canReadClass } from '@/lib/auth/access-policy';
import { ClassIdSchema, AcademicYearParamSchema } from '@/lib/validations/common-schema';
import { dalGet, dalSet, dalRemove, DalError } from '@/lib/dal/core';
import { assertWritableAcademicYear } from '@/lib/dal/academic-year-dal';
import { logAuditEvent } from '@/lib/audit/audit-service';
import { getOrGenerateCorrelationId } from '@/lib/security/correlation';
import { workspaceIdForClass } from '@/lib/auth/workspace-registry';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';

export const dynamic = 'force-dynamic';

const DocumentAssetSchema = z.object({
  ID_dokumen: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'ID dokumen harus 1-80 karakter alfanumerik'),
  Nama: z.string().min(1, 'Nama dokumen wajib diisi').max(200, 'Nama dokumen maksimal 200 karakter'),
  Kategori: z.enum(['Modul Ajar', 'RPP', 'LKPD', 'Silabus', 'Administrasi Kelas', 'Media Ajar', 'Lainnya']),
  Deskripsi: z.string().max(2000, 'Deskripsi maksimal 2000 karakter').default(''),
  url_file: z.string().url('URL tidak valid').regex(/^https:\/\//, 'URL dokumen wajib menggunakan HTTPS'),
  public_id: z.string().min(1).max(200),
  bytes: z.number().int().min(0).max(10485760, 'Ukuran dokumen maksimal 10 MiB')
}).strict();

const SaveBodySchema = z.object({
  action: z.literal('save'),
  document: DocumentAssetSchema,
  classId: ClassIdSchema,
  academicYear: AcademicYearParamSchema
}).strict();

const DeleteBodySchema = z.object({
  action: z.literal('delete'),
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/, 'ID dokumen tidak valid'),
  classId: ClassIdSchema,
  academicYear: AcademicYearParamSchema
}).strict();

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request, ['superuser', 'kepala_sekolah', 'operator']);
    if (auth.error || !auth.session) {
      return apiError(auth.error || 'Autentikasi gagal.', undefined, auth.status || 401);
    }
    const { searchParams } = new URL(request.url);
    const classId = ClassIdSchema.safeParse(searchParams.get('classId'));
    const year = AcademicYearParamSchema.safeParse(searchParams.get('academicYear'));
    if (!classId.success || !year.success) return apiError('Parameter tidak valid.', undefined, 400);
    if (!canReadClass(auth.session, classId.data)) {
      return apiError('Akses ditolak.', undefined, 403);
    }
    const data = await dalGet<Record<string, unknown>>('Dokumen', classId.data, year.data);
    return apiSuccess(data || {});
  } catch (err) {
    if (err instanceof DalError) return apiError('Penyimpanan sementara tidak tersedia.', undefined, 503);
    return apiError('Gagal memuat dokumen.', err);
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

  return withIdempotency(request, session.uid, async () => {
    try {
      const raw = await request.json().catch(() => null);
      if (!raw || typeof raw !== 'object') {
        return apiError('Payload tidak valid.', undefined, 400);
      }

      const action = (raw as { action?: string }).action;

      if (action === 'save') {
        const parsed = SaveBodySchema.safeParse(raw);
        if (!parsed.success) {
          return apiError('Data dokumen tidak valid: ' + parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
        }
        const { document, classId, academicYear } = parsed.data;

        if (!canWriteClass(session, classId, { category: 'documents' })) {
          return apiError('Akses ditolak: tidak berwenang mengelola dokumen kelas ini.', undefined, 403);
        }

        try {
          await assertWritableAcademicYear(academicYear, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        await dalSet(`Dokumen/${document.ID_dokumen}`, document, classId, academicYear);

        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'DOCUMENT_UPDATE',
          workspaceId: workspaceIdForClass(classId),
          status: 'success',
          details: { action: 'save', id: document.ID_dokumen, nama: document.Nama, classId, academicYear }
        });

        return apiSuccess(document);
      }

      if (action === 'delete') {
        const parsed = DeleteBodySchema.safeParse(raw);
        if (!parsed.success) {
          return apiError('Parameter hapus dokumen tidak valid: ' + parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
        }
        const { id, classId, academicYear } = parsed.data;

        if (!canWriteClass(session, classId, { category: 'documents' })) {
          return apiError('Akses ditolak: tidak berwenang menghapus dokumen kelas ini.', undefined, 403);
        }

        try {
          await assertWritableAcademicYear(academicYear, session.role);
        } catch (lockErr) {
          if (lockErr instanceof DalError) throw lockErr;
          return apiError(lockErr instanceof Error ? lockErr.message : `Tahun ajaran ${academicYear} telah dikunci/ditutup.`, undefined, 403);
        }

        await dalRemove(`Dokumen/${id}`, classId, academicYear);

        await logAuditEvent({
          requestId: getOrGenerateCorrelationId(request),
          actorUid: session.uid,
          actorName: session.name,
          actorRole: session.role,
          action: 'DOCUMENT_UPDATE',
          workspaceId: workspaceIdForClass(classId),
          status: 'success',
          details: { action: 'delete', id, classId, academicYear }
        });

        return apiSuccess({ deletedId: id });
      }

      return apiError(`Aksi '${action}' tidak dikenal.`, undefined, 400);
    } catch (err) {
      if (err instanceof DalError) {
        return apiError('Penyimpanan sementara tidak tersedia. Data BELUM tersimpan.', undefined, 503);
      }
      return apiError('Gagal memproses dokumen.', err);
    }
  });
}
