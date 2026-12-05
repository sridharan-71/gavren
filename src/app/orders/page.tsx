import Link from "next/link";
import { PackagePlus } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { listOrders } from "@/server/core/orders";
import { fmt } from "@/engine/calendar";
import { n, safeQty } from "@/lib/display";
import { Card, EmptyState, PageHeader, SynthBanner } from "@/components/ui";
import { ChanceBadge, LinkBtn, RefTag, StatusBadge } from "@/components/core/bits";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function OrdersPage() {
  const { s, db } = await pageSession("/orders");
  const orders = await listOrders(db, s.enterpriseId);
  return (
    <div className="space-y-6">
      <PageHeader title="Orders" subtitle="Every buyer order with its latest promise." actions={<LinkBtn href="/orders/new"><PackagePlus className="h-4 w-4" aria-hidden />New order</LinkBtn>} />
      {orders.some((o) => o.dataOrigin === "synthetic") && <SynthBanner />}
      <Card pad={false}>
        {orders.length === 0 ? <EmptyState icon={<PackagePlus className="h-5 w-5" />} title="No orders yet" text="Create the first order to check feasibility." action={<LinkBtn href="/orders/new">New order</LinkBtn>} /> : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[820px] text-sm">
                <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle">
                  <th className="py-2.5 pl-5 pr-3">Buyer</th><th className="px-3">Status</th><th className="px-3 text-right">Kits</th><th className="px-3">Due</th><th className="px-3">Latest promise</th><th className="px-3 text-right">Safe qty</th><th className="px-3 text-right">Hubs</th><th className="pr-5 text-right">Packed</th>
                </tr></thead>
                <tbody>{orders.map((o) => (
                  <tr key={o.id} className="border-b border-line-soft last:border-0 hover:bg-bg/60">
                    <td className="py-3 pl-5 pr-3"><Link href={`/orders/${o.id}`} className="font-medium text-ink hover:text-accent">{o.buyerName}</Link> <RefTag refText={o.ref} /></td>
                    <td className="px-3"><StatusBadge status={o.status} /></td>
                    <td className="num px-3 text-right">{n(o.qty)}</td>
                    <td className="num px-3">{fmt(o.deadline)}</td>
                    <td className="px-3">{o.latestPromise ? <span className="flex flex-wrap items-center gap-2"><ChanceBadge p={o.latestPromise.pOnTime} threshold={o.threshold} /><span className="num text-xs text-muted">{o.latestPromise.offerLabel}</span></span> : <span className="text-xs text-subtle">—</span>}</td>
                    <td className="num px-3 text-right">{o.latestPromise ? n(safeQty(o.latestPromise.qSafe)) : "—"}</td>
                    <td className="num px-3 text-right">{o.assignments.accepted}/3</td>
                    <td className="num pr-5 text-right">{n(o.packed)}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line-soft md:hidden">
              {orders.map((o) => (
                <li key={o.id}><Link href={`/orders/${o.id}`} className="block px-4 py-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">{o.buyerName}<RefTag refText={o.ref} /></div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2"><StatusBadge status={o.status} />{o.latestPromise && <ChanceBadge p={o.latestPromise.pOnTime} threshold={o.threshold} />}</div>
                  <div className="num mt-1.5 text-xs text-muted">{n(o.qty)} kits · due {fmt(o.deadline)} · {n(o.packed)} packed</div>
                </Link></li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
