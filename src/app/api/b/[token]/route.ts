import { getDb } from "@/server/db/client";
import { ApiError, handle } from "@/server/http";
import { buildBuyerView } from "@/server/quality/buyerView";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/b/:token → BuyerOrderView (public, read-only). Unknown, expired or revoked → 404. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const view = await buildBuyerView(await getDb(), token);
  if (!view) throw new ApiError("NOT_FOUND", "Not found.");
  return NextResponse.json({ data: view }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" } });
});
