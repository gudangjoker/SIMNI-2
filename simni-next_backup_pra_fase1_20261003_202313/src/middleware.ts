import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isRouteAllowed } from '@/lib/auth/access-policy';
import { UserRole } from '@/types/auth';
import { verifySignedSessionToken } from '@/lib/auth/session-token';

const PUBLIC_EXEMPT_PATHS = [
  '/login',
  '/register',
  '/forgot-password',
  '/offline',
  '/favicon.ico',
  '/manifest.json',
  '/sw.js',
  '/icon.png',
  '/simni-logo.png'
];

/**
 * Edge Middleware for Zero-Trust Session & RBAC Enforcement (Audit 2 - Dimension 2)
 * Validates session at Edge before Server Components or Client Pages execute.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 1. Bypass static internal assets, API routes, and public paths
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/icons') ||
    pathname.startsWith('/api') || // APIs handle their own granular requireAuth with JSON envelopes
    PUBLIC_EXEMPT_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
  ) {
    return NextResponse.next();
  }

  // 2. Extract and verify session from cookie
  const sessionCookie = request.cookies.get('simni_session');
  let role: UserRole | null = null;

  if (sessionCookie?.value) {
    const verified = await verifySignedSessionToken(sessionCookie.value.trim());
    if (verified?.role) {
      role = verified.role as UserRole;
    }
  }

  // 3. Fallback to custom session header if present
  if (!role) {
    const sessionHeader = request.headers.get('x-simni-session');
    if (sessionHeader) {
      const verified = await verifySignedSessionToken(sessionHeader.trim());
      if (verified?.role) {
        role = verified.role as UserRole;
      }
    }
  }

  // 4. Unauthenticated: Redirect to login with callback URL
  if (!role) {
    if (pathname === '/') {
      return NextResponse.redirect(new URL('/login', request.url));
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 5. Authenticated: Enforce Role-Based Access Control (RBAC)
  if (pathname !== '/' && !isRouteAllowed(role, pathname)) {
    const dashboardUrl = new URL('/dashboard', request.url);
    dashboardUrl.searchParams.set('denied', 'true');
    return NextResponse.redirect(dashboardUrl);
  }

  // 6. Append security headers at Edge boundary
  const response = NextResponse.next();
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public asset extensions (.png, .jpg, .svg, etc)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
