import { getDb } from "@/server/db/client";
import { ApiError, handle, ok, parseBody } from "@/server/http";
import { encodeSession, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth/session";
import { checkLogin, clearLoginFailures, clientIp, getMe, loginThrottled, noteLoginFailure } from "@/server/core/auth";
import { LoginBody } from "@/contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const { email, password } = await parseBody(req, LoginBody);
  const db = await getDb();
  const ip = clientIp(req);
  if (await loginThrottled(db, email, ip)) throw new ApiError("UNAUTHORIZED", "Too many attempts. Wait 15 minutes and try again.");
  const u = await checkLogin(db, email, password);
  if (!u) { await noteLoginFailure(db, email, ip); throw new ApiError("UNAUTHORIZED", "Email or password is not correct."); }
  await clearLoginFailures(db, email);
  const res = ok(await getMe(db, u));
  res.cookies.set(SESSION_COOKIE, encodeSession(u), sessionCookieOptions);
  return res;
});
