import { handle, ok, parseBody } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { updateOrderStatus } from "@/server/core/orders";
import { getOrderDetail } from "@/server/core/detail";
import { UpdateOrderStatus } from "@/contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: Params<"id">) => {
  const { s, db } = await staff();
  return ok(await getOrderDetail(db, s.enterpriseId, (await params).id));
});

export const PATCH = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const { status } = await parseBody(req, UpdateOrderStatus);
  return ok(await updateOrderStatus(db, s.enterpriseId, (await params).id, status, actor));
});
