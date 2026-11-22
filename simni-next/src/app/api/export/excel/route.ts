import { NextRequest } from 'next/server';
import { requireAuth } from '@/lib/auth/server-session';
import { apiSuccess, apiError } from '@/lib/utils/api-response';
import { checkContentLength, MAX_JSON_BODY_BYTES } from '@/lib/security/request-size';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const ExcelExportPayloadSchema = z.object({
  title: z.string().max(120).optional().default('Laporan_SIMNI'),
  sheets: z.array(z.record(z.string().max(64), z.unknown())).max(20).optional().default([])
});

export async function POST(req: NextRequest) {
  const sizeError = checkContentLength(req, MAX_JSON_BODY_BYTES);
  if (sizeError) return sizeError;

  try {
    const auth = await requireAuth(req);
    if (auth.error) {
      return apiError(auth.error, undefined, auth.status || 401);
    }

    const body = await req.json();
    const parsed = ExcelExportPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.issues.map(i => i.message).join(', '), undefined, 400);
    }

    const { title, sheets } = parsed.data;

    return apiSuccess({
      title: title || 'Laporan_SIMNI',
      exportedAt: new Date().toISOString(),
      sheetsCount: sheets.length
    });
  } catch (err: unknown) {
    return apiError('Ekspor Excel server-side gagal.', err);
  }
}
