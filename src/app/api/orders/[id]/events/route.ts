import { handle, ok } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { listEvents } from "@/server/core/detail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: Params<"id">) => {
  const { s, db } = await staff();
  return ok(await listEvents(db, s.enterpriseId, (await params).id));
});
