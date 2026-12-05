import { handle, ok } from "@/server/http";
import { staff } from "@/server/core/ctx";
import { listCoordinators, listHubs } from "@/server/core/hubs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const { s, db } = await staff();
  return ok({ hubs: await listHubs(db, s.enterpriseId), coordinators: await listCoordinators(db, s.enterpriseId) });
});
