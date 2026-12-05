import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { NewSpecItem } from "@/contracts";
import { orderIdParam, readOrderBody, validate } from "@/server/quality/scope";
import { createSpecItem, listSpecItems } from "@/server/quality/specItems";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/spec-items?orderId=… → { items, hubs } */
export const GET = handle(async (req: Request) => {
  const s = await requireSession();
  return ok(await listSpecItems(await getDb(), s.enterpriseId, orderIdParam(req)));
});

/** POST /api/spec-items { orderId, hubId, label, severity, description } */
export const POST = handle(async (req: Request) => {
  const s = await requireSession();
  const { orderId, rest } = await readOrderBody(req);
  const input = validate(NewSpecItem, rest);
  return ok(await createSpecItem(await getDb(), s.enterpriseId, orderId, input), 201);
});
