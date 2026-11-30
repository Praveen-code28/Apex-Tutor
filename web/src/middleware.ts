import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE } from "@/lib/constants";

/**
 * Fast pre-filter only. The cookie is signed and verified by FastAPI; the
 * dashboard re-checks the session server-side before rendering any data, so a
 * forged or stale cookie gets no further than a redirect back to /login.
 *
 * This deliberately does not redirect signed-in visitors away from /login:
 * a stale cookie plus that redirect is a redirect loop.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/dashboard") && !request.cookies.has(SESSION_COOKIE)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*"],
};