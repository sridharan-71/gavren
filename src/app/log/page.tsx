import Link from "next/link";
import { ArrowRight, ClipboardList } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { listOrders } from "@/server/core/orders";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { Card, EmptyState, PageHeader, SynthBanner } from "@/components/ui";
import { LinkBtn, RefTag, StatusBadge } from "@/components/core/bits";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function LogIndex() {
  const { s, db } = await pageSession("/log");
  const orders = (await listOrders(db, s.enterpriseId)).filter((o) => o.status === "in_production" || o.status === "promised");
  return (
    <div className="space-y-6">
      <PageHeader title="Daily log" subtitle="Pick an order to record today's output, stage by stage." />
      <SynthBanner />
      <Card pad={false}>
        {orders.length === 0 ? (
          <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No orders in production" text="Logs open once an order is promised." action={<LinkBtn href="/orders" kind="secondary">See orders</LinkBtn>} />
        ) : (
          <ul className="divide-y divide-line-soft">
            {orders.map((o) => (
              <li key={o.id}><Link href={`/log/${o.id}`} className="flex min-h-16 items-center justify-between gap-3 px-5 py-4 hover:bg-bg/60">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-ink">{o.buyerName}<RefTag refText={o.ref} /><StatusBadge status={o.status} /></div>
                  <div className="num mt-0.5 text-xs text-muted">{n(o.packed)} of {n(o.qty)} packed · last log {o.lastLogDate ? fmt(o.lastLogDate) : "none"} · due {fmt(o.deadline)}</div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 text-accent" aria-hidden />
              </Link></li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
