import { handle, ok } from "@/server/http";
import { staff } from "@/server/core/ctx";
import { addCoordinator } from "@/server/core/hubs";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request) => {
  const { s, db, actor } = await staff();
  return ok(await addCoordinator(db, s.enterpriseId, await readJson(req), actor), 201);
});
