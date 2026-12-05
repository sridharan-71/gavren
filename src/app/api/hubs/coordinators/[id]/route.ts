import { z } from "zod";
import { handle, ok, parseBody } from "@/server/http";
import { staff, type Params } from "@/server/core/ctx";
import { setCoordinatorActive } from "@/server/core/hubs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ active: z.boolean() }).strict();

export const PATCH = handle(async (req: Request, { params }: Params<"id">) => {
  const { s, db, actor } = await staff();
  const { active } = await parseBody(req, Body);
  await setCoordinatorActive(db, s.enterpriseId, (await params).id, active, actor);
  return ok({ active });
});
