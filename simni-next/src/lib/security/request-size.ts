import { apiError } from '@/lib/utils/api-response';
import { NextResponse } from 'next/server';

export const MAX_JSON_BODY_BYTES = 1024 * 1024; // 1 MB
export const MAX_BATCH_GRADES_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Validasi Content-Length header untuk mencegah Denial-of-Service melalui payload raksasa.
 * Mengembalikan NextResponse 413 jika melebihi batas, atau null jika valid.
 */
export function checkContentLength(
  req: Request,
  maxBytes: number = MAX_JSON_BODY_BYTES
): NextResponse | null {
  const clHeader = req.headers.get('content-length');
  if (clHeader) {
    const bytes = parseInt(clHeader, 10);
    if (!isNaN(bytes) && bytes > maxBytes) {
      const maxMb = Math.round(maxBytes / (1024 * 1024));
      return apiError(`Ukuran body permintaan melebihi batas maksimum (${maxMb} MB).`, undefined, 413);
    }
  }
  return null;
}
