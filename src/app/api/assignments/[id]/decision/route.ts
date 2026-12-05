import { handle, ok } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { decideAssignment } from "@/server/core/assignments";
import { readJson } from "@/server/core/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const body = await readJson(req);
  if (body && typeof body === "object") (body as { source?: string }).source = "web";
  const { assignment, replay } = await decideAssignment(db, s.enterpriseId, (await params).id, body, actor);
  return ok(assignment, 200, replay);
});
