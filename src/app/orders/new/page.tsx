import { pageSession } from "@/server/core/page";
import { getConfig } from "@/server/core/config";
import { workingDays } from "@/engine/calendar";
import { todayIST } from "@/server/core/util";
import { NewOrderForm } from "@/components/core/NewOrderForm";
import { PageHeader, SynthBanner } from "@/components/ui";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function NewOrderPage() {
  const { s, db } = await pageSession("/orders/new");
  const cfg = await getConfig(db, s.enterpriseId);
  const today = todayIST();
  const start = workingDays(today, 1, cfg.input.holidays, cfg.input.extraWorkdays)[0];
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="New order" subtitle="Enter the buyer's request. Feasibility is checked on the next screen." />
      <SynthBanner />
      <NewOrderForm defaults={{ start, horizonDays: cfg.input.horizonDays, product: "Gift kit v1: bowl + coaster set + diya pair" }} />
    </div>
  );
}
