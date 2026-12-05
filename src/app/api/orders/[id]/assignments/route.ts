import { handle, ok } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { listAssignments, proposeAssignments, suggestAllocation } from "@/server/core/assignments";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_req: Request, { params }: Params<"id">) => {
  const { s, db } = await staff();
  const id = (await params).id;
  return ok({ assignments: await listAssignments(db, s.enterpriseId, id), suggestion: await suggestAllocation(db, s.enterpriseId, id) });
});

export const POST = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const { assignments, replay } = await proposeAssignments(db, s.enterpriseId, (await params).id, await readJson(req), actor);
  return ok(assignments, replay ? 200 : 201, replay);
});
