// Edge gate: only checks that a session cookie is present. The signature and expiry are verified
// on the server (requireSession / getSession) by every page and route that reads data.
import { NextResponse, type NextRequest } from "next/server";

const COOKIE = "gavren_session"; // same name as src/server/auth/session.ts (that module is Node-only)

const PUBLIC_PAGES = [/^\/login$/, /^\/b(\/|$)/];
const PUBLIC_API = [/^\/api\/b(\/|$)/, /^\/api\/auth\/login$/, /^\/api\/whatsapp\/webhook$/];

const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF defence in depth (the session cookie is also SameSite=Lax): a state-changing API request sent by a
 * browser must come from this same site. Requests without Origin (curl, server-to-server) carry no
 * browser cookies automatically, so they are not a CSRF risk. The WhatsApp webhook is signed instead.
 */
export function crossSiteWrite(req: { method: string; headers: Headers; nextUrl: { pathname: string; host: string } }): boolean {
  if (!UNSAFE.has(req.method) || !req.nextUrl.pathname.startsWith("/api/") || req.nextUrl.pathname === "/api/whatsapp/webhook") return false;
  if (req.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") return origin === "null";
  try { return new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.nextUrl.host); } catch { return true; }
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");
  if (crossSiteWrite(req)) return NextResponse.json({ error: { code: "FORBIDDEN", message: "Cross-site request blocked." } }, { status: 403 });
  // Public demo mode: no sign-in page; the server gives sessionless visitors the demo enterprise.
  if (process.env.DEMO_MODE === "1") {
    if (pathname === "/login") { const url = req.nextUrl.clone(); url.pathname = "/"; url.search = ""; return NextResponse.redirect(url); }
    return NextResponse.next();
  }
  if ((isApi ? PUBLIC_API : PUBLIC_PAGES).some((r) => r.test(pathname))) return NextResponse.next();
  if (req.cookies.get(COOKIE)?.value) return NextResponse.next();
  if (isApi) return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Please sign in." } }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  // everything except Next internals and static files
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|woff2?)$).*)"],
};
