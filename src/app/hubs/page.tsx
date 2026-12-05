import { pageSession } from "@/server/core/page";
import { listCoordinators, listHubs } from "@/server/core/hubs";
import { HubsAdmin } from "@/components/core/HubsAdmin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function HubsPage() {
  const { s, db } = await pageSession("/hubs");
  const [hubs, coordinators] = await Promise.all([listHubs(db, s.enterpriseId), listCoordinators(db, s.enterpriseId)]);
  // only whether each setting is present — never its value
  const wa = {
    inbound: !!process.env.WHATSAPP_APP_SECRET && !!process.env.WHATSAPP_VERIFY_TOKEN,
    outbound: !!process.env.WHATSAPP_PHONE_NUMBER_ID && !!process.env.WHATSAPP_ACCESS_TOKEN,
  };
  return <HubsAdmin hubs={hubs} coordinators={coordinators} wa={wa} />;
}
