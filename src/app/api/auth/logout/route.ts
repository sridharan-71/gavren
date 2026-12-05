import { handle, ok } from "@/server/http";
import { SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async () => {
  const res = ok({ signedOut: true });
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
  return res;
});
