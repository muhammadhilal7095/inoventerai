import { NextResponse, type NextRequest } from "next/server";
import { isAuthEnabled, SESSION_COOKIE, verifySessionToken } from "@/lib/server/session";

/**
 * Fast first gate for pages: no valid session → /login; non-admin on /admin → /.
 * API routes and pages also re-check the session fully on the server.
 */
export async function proxy(request: NextRequest) {
  if (!isAuthEnabled()) return NextResponse.next();
  const session = await verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value);
  const url = request.nextUrl.clone();
  url.search = "";
  if (!session) {
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  if (request.nextUrl.pathname.startsWith("/admin") && session.r !== "admin") {
    url.pathname = "/";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|login|_next/static|_next/image|favicon.ico|icon|apple-icon|manifest.webmanifest|sw.js|offline.html|icons|brand).*)",
  ],
};
