import { pageSession } from "@/server/core/page";
import { getConfig } from "@/server/core/config";
import { SetupEditor } from "@/components/core/SetupEditor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function SetupPage() {
  const { s, db } = await pageSession("/setup");
  const cfg = await getConfig(db, s.enterpriseId);
  return <SetupEditor initial={cfg} />;
}
