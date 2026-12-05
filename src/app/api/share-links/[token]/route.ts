import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { revokeShareLink } from "@/server/quality/shareLinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** DELETE /api/share-links/:token → revokes the link (it then behaves like an unknown link). */
export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const s = await requireSession();
  const { token } = await ctx.params;
  return ok(await revokeShareLink(await getDb(), s.enterpriseId, token));
});
