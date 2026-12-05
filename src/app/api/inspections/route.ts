import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { NewInspection } from "@/contracts";
import { orderIdParam, readOrderBody, validate } from "@/server/quality/scope";
import { listInspections, recordInspection } from "@/server/quality/inspections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/inspections?orderId=… → LotView[] (newest first) */
export const GET = handle(async (req: Request) => {
  const s = await requireSession();
  return ok(await listInspections(await getDb(), s.enterpriseId, orderIdParam(req)));
});

/** POST /api/inspections { orderId, ...NewInspection } → the judged lot. Idempotent on clientEventId. */
export const POST = handle(async (req: Request) => {
  const s = await requireSession();
  const { orderId, rest } = await readOrderBody(req);
  const input = validate(NewInspection, rest);
  const { lot, replay } = await recordInspection(await getDb(), s.enterpriseId, orderId, input, { source: "web", actorLabel: s.email });
  return ok(lot, replay ? 200 : 201, replay);
});
