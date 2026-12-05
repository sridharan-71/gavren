import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { NewShareLink } from "@/contracts";
import { orderIdParam, readOrderBody, validate } from "@/server/quality/scope";
import { createShareLink, listShareLinks } from "@/server/quality/shareLinks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/share-links?orderId=… → ShareLinkView[] */
export const GET = handle(async (req: Request) => {
  const s = await requireSession();
  return ok(await listShareLinks(await getDb(), s.enterpriseId, orderIdParam(req)));
});

/** POST /api/share-links { orderId, days } → new read-only buyer link */
export const POST = handle(async (req: Request) => {
  const s = await requireSession();
  const { orderId, rest } = await readOrderBody(req);
  const { days } = validate(NewShareLink, rest);
  return ok(await createShareLink(await getDb(), s.enterpriseId, orderId, days), 201);
});
