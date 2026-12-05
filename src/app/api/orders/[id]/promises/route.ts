import { handle, ok } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { computePromise, listPromises } from "@/server/core/promises";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: Params<"id">) => {
  const { s, db } = await staff();
  return ok(await listPromises(db, s.enterpriseId, (await params).id));
});

export const POST = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const { promise, replay } = await computePromise(db, s.enterpriseId, (await params).id, await readJson(req), actor);
  return ok(promise, replay ? 200 : 201, replay);
});
