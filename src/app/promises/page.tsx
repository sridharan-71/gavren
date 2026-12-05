import Link from "next/link";
import { History } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { listAllPromises } from "@/server/core/detail";
import { fmt } from "@/engine/calendar";
import { n, pctShort, safeQty } from "@/lib/display";
import { Badge, Card, EmptyState, PageHeader, SynthBanner } from "@/components/ui";
import { fmtWhen, LinkBtn, RefTag } from "@/components/core/bits";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function PromisesPage() {
  const { s, db } = await pageSession("/promises");
  const list = await listAllPromises(db, s.enterpriseId);
  return (
    <div className="space-y-6">
      <PageHeader title="All promises" subtitle="Every promise and re-promise, newest first. Each keeps its seed and full inputs, so it can be reproduced exactly." />
      <SynthBanner />
      <Card pad={false}>
        {list.length === 0 ? <EmptyState icon={<History className="h-5 w-5" />} title="No promises yet" text="Check feasibility on an order to store its first promise." action={<LinkBtn href="/orders">Orders</LinkBtn>} /> : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-sm">
                <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle">
                  <th className="py-2.5 pl-5 pr-3">Saved</th><th className="px-3">Order</th><th className="px-3">Type</th><th className="px-3">Offer</th><th className="px-3 text-right">Chance as asked</th><th className="px-3 text-right">Safe qty</th><th className="px-3 text-right">Expected – safe date</th><th className="pr-5">Simulation</th>
                </tr></thead>
                <tbody>{list.map((p) => (
                  <tr key={p.id} className="border-b border-line-soft last:border-0 hover:bg-bg/60">
                    <td className="whitespace-nowrap py-3 pl-5 pr-3 text-[13px] text-muted">{fmtWhen(p.createdAt)}</td>
                    <td className="px-3"><Link href={`/orders/${p.orderId}#promise`} className="text-ink hover:text-accent">{p.buyerName}</Link> <RefTag refText={p.ref} /></td>
                    <td className="px-3"><Badge tone={p.kind === "initial" ? "accent" : "info"}>{p.kind === "initial" ? "Initial" : `Re-promise (${p.loggedDays}d)`}</Badge></td>
                    <td className="num px-3 font-medium text-ink">{p.offerLabel}</td>
                    <td className="num px-3 text-right">{pctShort(p.pOnTime)}</td>
                    <td className="num px-3 text-right">{n(safeQty(p.qSafe))}</td>
                    <td className="num whitespace-nowrap px-3 text-right">{fmt(p.p50)} – {fmt(p.p80)}</td>
                    <td className="num pr-5 text-xs text-muted">seed {p.seed} · {n(p.runs)} runs{p.levers.length ? ` · ${p.levers.length} fix${p.levers.length > 1 ? "es" : ""}` : ""}</td>
                  </tr>))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-line-soft md:hidden">
              {list.map((p) => (
                <li key={p.id}><Link href={`/orders/${p.orderId}#promise`} className="block px-4 py-4">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone={p.kind === "initial" ? "accent" : "info"}>{p.kind === "initial" ? "Initial" : "Re-promise"}</Badge><span className="text-xs text-muted">{fmtWhen(p.createdAt)}</span></div>
                  <div className="num mt-1.5 font-semibold text-ink">{p.offerLabel}</div>
                  <div className="text-xs text-muted">{p.buyerName} #{p.ref}</div>
                  <dl className="num mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><dt className="text-muted">Chance</dt><dd className="font-medium text-ink">{pctShort(p.pOnTime)}</dd></div>
                    <div><dt className="text-muted">Safe qty</dt><dd className="font-medium text-ink">{n(safeQty(p.qSafe))}</dd></div>
                    <div><dt className="text-muted">Safe date</dt><dd className="font-medium text-ink">{fmt(p.p80)}</dd></div>
                  </dl>
                </Link></li>
              ))}
            </ul>
            <p className="border-t border-line-soft px-5 py-3 text-xs text-muted">Comparing promises with actual deliveries over many orders is how GAVREN gets calibrated. See Reliability.</p>
          </>
        )}
      </Card>
    </div>
  );
}
