import { handle, ok } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { listLogs, postLogs } from "@/server/core/logs";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: Params<"id">) => {
  const { s, db } = await staff();
  return ok(await listLogs(db, s.enterpriseId, (await params).id));
});

/** Rows sent by the browser are always recorded as source 'web', whatever the body says. */
export const POST = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const body = (await readJson(req)) as { stages?: { source?: string }[]; pack?: { source?: string } | null } | null;
  if (body && typeof body === "object") {
    if (Array.isArray(body.stages)) body.stages.forEach((r) => { if (r && typeof r === "object") r.source = "web"; });
    if (body.pack && typeof body.pack === "object") body.pack.source = "web";
  }
  const result = await postLogs(db, s.enterpriseId, (await params).id, body, actor);
  return ok(result, result.replay ? 200 : 201, result.replay);
});
