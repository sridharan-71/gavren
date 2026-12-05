import { handle, ok } from "@/server/http";
import { staff } from "@/server/core/ctx";
import { createOrder, listOrders } from "@/server/core/orders";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const { s, db } = await staff();
  return ok(await listOrders(db, s.enterpriseId));
});

export const POST = handle(async (req: Request) => {
  const { s, db, actor } = await staff();
  const { order, replay } = await createOrder(db, s.enterpriseId, await readJson(req), actor);
  return ok(order, replay ? 200 : 201, replay);
});
