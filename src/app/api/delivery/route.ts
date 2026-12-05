import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { NewDelivery } from "@/contracts";
import { orderIdParam, readOrderBody, validate } from "@/server/quality/scope";
import { getDelivery, recordDelivery } from "@/server/quality/delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/delivery?orderId=… → Delivery | null */
export const GET = handle(async (req: Request) => {
  const s = await requireSession();
  return ok(await getDelivery(await getDb(), s.enterpriseId, orderIdParam(req)));
});

/** PUT /api/delivery { orderId, deliveredOn, qtyDelivered, buyerRejects } → Delivery; order becomes 'delivered'. */
export const PUT = handle(async (req: Request) => {
  const s = await requireSession();
  const { orderId, rest } = await readOrderBody(req);
  const input = validate(NewDelivery, rest);
  return ok(await recordDelivery(await getDb(), s.enterpriseId, orderId, input, { source: "web", actorLabel: s.email }));
});
