import { getDb } from "@/server/db/client";
import { ApiError, handle } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { Uuid } from "@/contracts";
import { getPhoto, photoResponse } from "@/server/quality/photos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/photos/:id — staff only, same enterprise. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const s = await requireSession();
  const { id } = await ctx.params;
  if (!Uuid.safeParse(id).success) throw new ApiError("NOT_FOUND", "Photo not found.");
  const p = await getPhoto(await getDb(), s.enterpriseId, id);
  if (!p) throw new ApiError("NOT_FOUND", "Photo not found.");
  return photoResponse(p, "private");
});
