import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export interface ProcessedMutationRecord {
  status: 'processing' | 'done';
  actorUid: string;
  startedAt: number;
  completedAt?: number;
  statusCode?: number;
  responseBody?: unknown;
}

/**
 * Server-Side Atomic Idempotency Guard (PROMPT 3)
 * Guarantees that any replayed mutation (from network retries or offline sync queues)
 * is executed at most once.
 */
export async function withIdempotency(
  req: NextRequest | Request,
  actorUid: string,
  handler: () => Promise<NextResponse | Response>
): Promise<NextResponse | Response> {
  const mutationId = req.headers.get('x-mutation-id')?.trim();

  // If no mutation id is supplied, execute handler directly
  if (!mutationId) {
    return await handler();
  }

  // Validate format: 10-80 characters, alphanumeric with underscores and dashes
  const validPattern = /^[a-zA-Z0-9_-]{10,80}$/;
  if (!validPattern.test(mutationId)) {
    return NextResponse.json(
      { success: false, error: 'Header x-mutation-id tidak valid (harus 10-80 karakter alfanumerik, _, -).' },
      { status: 400 }
    );
  }

  let adminDatabase;
  try {
    const admin = getFirebaseAdmin();
    adminDatabase = admin.adminDatabase;
  } catch (err) {
    console.error('[Idempotency] Gagal inisialisasi Firebase Admin (Fail-Closed):', err);
    return NextResponse.json(
      { success: false, error: 'Penyimpanan sementara tidak tersedia. Gagal mengamankan idempotensi.' },
      { status: 503 }
    );
  }

  const path = `administrativeOperations/processedMutations/${mutationId}`;
  const mutationRef = adminDatabase.ref(path);
  const now = Date.now();

  try {
    const txResult = await mutationRef.transaction((current: ProcessedMutationRecord | null) => {
      if (current) {
        if (current.status === 'done') {
          return; // Abort transaction because already completed
        }

        if (current.status === 'processing') {
          // If started less than 2 minutes ago, consider in-flight
          if (now - (current.startedAt || 0) < 120_000) {
            return; // Abort transaction
          }
          // If > 2 minutes, allow takeover
        }
      }

      // Reserve processing slot
      return {
        status: 'processing',
        actorUid: actorUid || 'system',
        startedAt: now
      };
    });

    if (!txResult.committed) {
      // Read current state from transaction snapshot or direct get
      const snap = (txResult.snapshot && typeof txResult.snapshot.exists === 'function' && txResult.snapshot.exists())
        ? txResult.snapshot
        : await mutationRef.get();

      if (snap && typeof snap.exists === 'function' && snap.exists()) {
        const val = snap.val() as ProcessedMutationRecord;
        if (val.status === 'done') {
          const statusCode = val.statusCode || 200;
          return NextResponse.json(val.responseBody, { status: statusCode });
        }
        if (val.status === 'processing' && now - (val.startedAt || 0) < 120_000) {
          return NextResponse.json(
            { success: false, error: 'Permintaan mutasi dengan ID ini sedang diproses. Silakan tunggu.' },
            { status: 409 }
          );
        }
      }

      // RTDB transaction failed or aborted unexpectedly -> Fail closed
      return NextResponse.json(
        { success: false, error: 'Penyimpanan sementara tidak tersedia. Gagal mengamankan idempotensi.' },
        { status: 503 }
      );
    }
  } catch (err) {
    console.error('[Idempotency] Gagal melakukan reservasi idempotensi (Fail-Closed):', err);
    return NextResponse.json(
      { success: false, error: 'Penyimpanan sementara tidak tersedia. Gagal mengamankan idempotensi.' },
      { status: 503 }
    );
  }

  // Execute actual mutation handler
  let response: NextResponse | Response;
  try {
    response = await handler();
  } catch (handlerErr) {
    // If handler throws error, remove reservation so retry can succeed
    await mutationRef.remove().catch((e) => console.warn('[Idempotency] Gagal menghapus reservasi setelah error:', e));
    throw handlerErr;
  }

  // If handler returned error status (>= 400), remove reservation so retry can succeed
  if (response.status >= 400) {
    await mutationRef.remove().catch((e) => console.warn('[Idempotency] Gagal menghapus reservasi setelah status error:', e));
    return response;
  }

  // Handler succeeded: record 'done' along with response data
  try {
    const cloned = response.clone();
    let responseData: unknown = null;
    try {
      responseData = await cloned.json();
    } catch {
      responseData = { status: response.status, ok: true };
    }

    await mutationRef.set({
      status: 'done',
      actorUid: actorUid || 'system',
      startedAt: now,
      completedAt: Date.now(),
      statusCode: response.status,
      responseBody: responseData
    });
  } catch (saveErr) {
    console.error('[Idempotency] Gagal menyimpan status akhir mutasi:', saveErr);
  }

  return response;
}
