import { getDb } from "@/server/db/client";
import { ApiError, handle } from "@/server/http";
import { getPhotoForOrder, photoResponse } from "@/server/quality/photos";
import { resolveShareLink } from "@/server/quality/shareLinks";
import { buyerPhotoList } from "@/server/quality/buyerView";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/b/:token/photos/:n — public. n is the photo's position (1, 2, 3…) within the order behind a valid link. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ token: string; photoId: string }> }) => {
  const { token, photoId } = await ctx.params;
  const db = await getDb();
  const orderId = await resolveShareLink(db, token);
  if (!orderId || !/^[1-9]\d{0,3}$/.test(photoId)) throw new ApiError("NOT_FOUND", "Not found.");
  const target = (await buyerPhotoList(db, orderId))[Number(photoId) - 1];
  const p = target ? await getPhotoForOrder(db, orderId, target.id) : null;
  if (!p) throw new ApiError("NOT_FOUND", "Not found.");
  const res = photoResponse(p, "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
});
