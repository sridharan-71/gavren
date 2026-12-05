import { handle, ok } from "@/server/http";
import { staff } from "@/server/core/ctx";
import { getConfig, putConfig } from "@/server/core/config";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const { s, db } = await staff();
  return ok(await getConfig(db, s.enterpriseId));
});

export const PUT = handle(async (req: Request) => {
  const { s, db, actor } = await staff();
  return ok(await putConfig(db, s.enterpriseId, await readJson(req), actor));
});
