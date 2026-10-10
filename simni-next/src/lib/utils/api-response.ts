import { NextResponse } from 'next/server';

export interface StandardApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  errorId?: string;
  count?: number;
}

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0'
};

export function apiSuccess<T>(data: T, status = 200, extra?: Record<string, unknown>): NextResponse<StandardApiResponse<T>> {
  return NextResponse.json(
    {
      success: true,
      data,
      ...extra
    },
    { 
      status,
      headers: NO_CACHE_HEADERS
    }
  );
}

export function apiError(
  clientMessage: string,
  internalError?: unknown,
  status = 500
): NextResponse<StandardApiResponse<never>> {
  const errorId = `ERR_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  // Log full diagnostics securely on server only
  console.error(`[SIMNI Server Error] [${errorId}] ${clientMessage}:`, internalError);

  // Return only sanitized message and error tracking id to client
  return NextResponse.json(
    {
      success: false,
      error: clientMessage,
      errorId
    },
    { 
      status,
      headers: NO_CACHE_HEADERS
    }
  );
}
