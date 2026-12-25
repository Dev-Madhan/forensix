import { NextRequest, NextResponse } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { auth } from "@/lib/auth";

// Routes that require authentication
const PROTECTED_ROUTES = ["/dashboard", "/cases", "/case-details", "/criminals", "/reports", "/evidence", "/sketch", "/admin", "/profile", "/settings"];

// Routes only for unauthenticated users
const AUTH_ROUTES = ["/auth", "/signup"];

// Admin-only routes
const ADMIN_ROUTES = ["/admin"];

function withPathnameHeader(request: NextRequest, pathname: string): NextResponse {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-forensix-pathname", pathname);
  return NextResponse.next({
    request: { headers: requestHeaders },
  });
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const appUrl = request.nextUrl.origin;

  const isProtected = PROTECTED_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
  const isAuthRoute = AUTH_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );

  // Public non-auth routes pass straight through with pathname header (no DB/session hit)
  if (!isProtected && !isAuthRoute) {
    return withPathnameHeader(request, pathname);
  }

  // Fast optimistic cookie check avoids DB/crypto work when unauthenticated visitors
  // hit /auth, /signup, or protected routes with no session cookie.
  const sessionCookie = getSessionCookie(request);

  if (!sessionCookie) {
    if (isProtected) {
      const loginUrl = new URL("/auth", appUrl);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(loginUrl);
    }
    // Unauthenticated user visiting /auth or /signup — render immediately
    return withPathnameHeader(request, pathname);
  }

  // Session cookie exists — verify via Better Auth (served from encrypted cookieCache when warm)
  let session = null;
  let user = null;
  try {
    const sessionResponse = await auth.api.getSession({ headers: request.headers });
    session = sessionResponse?.session ?? null;
    user = sessionResponse?.user ?? null;
  } catch (error) {
    console.error("[Proxy] Session check error:", error);
  }

  if (isProtected && !session) {
    const loginUrl = new URL("/auth", appUrl);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthRoute && session) {
    return NextResponse.redirect(new URL("/", appUrl));
  }

  if (
    session &&
    user &&
    ADMIN_ROUTES.some(
      (route) => pathname === route || pathname.startsWith(`${route}/`)
    )
  ) {
    if (user.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/cases", appUrl));
    }
  }

  return withPathnameHeader(request, pathname);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|images/|api/).*)",
  ],
};
