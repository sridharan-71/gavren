import { getDb } from "@/server/db/client";
import { handle, ok } from "@/server/http";
import { requireSession } from "@/server/auth/session";
import { reliabilityFor } from "@/server/quality/reliabilityRepo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/reliability → { records, summary } for the signed-in enterprise. */
export const GET = handle(async () => {
  const s = await requireSession();
  return ok(await reliabilityFor(await getDb(), s.enterpriseId));
});
