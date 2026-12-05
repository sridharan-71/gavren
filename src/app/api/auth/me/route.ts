import { ApiError, handle, ok } from "@/server/http";
import { getMe } from "@/server/core/auth";
import { staff } from "@/server/core/ctx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const { s, db } = await staff();
  const me = await getMe(db, s);
  if (!me) throw new ApiError("UNAUTHORIZED", "Please sign in.");
  return ok(me);
});
