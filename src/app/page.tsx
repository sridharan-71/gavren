import Link from "next/link";
import { ArrowRight, ClipboardList, Hourglass, PackagePlus, Sparkles, TriangleAlert } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { getDashboard } from "@/server/core/detail";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { Card, EmptyState, PageHeader, SynthBanner } from "@/components/ui";
import { ChanceBadge, fmtWhen, LinkBtn, RefTag, StatusBadge } from "@/components/core/bits";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Home() {
  const { s, db } = await pageSession();
  const d = await getDashboard(db, s.enterpriseId);
  const live = d.active.find((o) => o.id === d.liveDemoOrderId);
  return (
    <div className="space-y-6">
      <PageHeader title="Operations" subtitle={d.enterpriseName}
        actions={<><LinkBtn href="/orders/new"><PackagePlus className="h-4 w-4" aria-hidden />New order</LinkBtn><LinkBtn href="/log" kind="secondary"><ClipboardList className="h-4 w-4" aria-hidden />Daily log</LinkBtn></>} />
      {d.synthetic && <SynthBanner />}

      {live && (
        <Link href={`/orders/${live.id}`} className="block rounded-xl border border-accent/25 bg-accent-50 p-5 shadow-[var(--shadow-card)] transition-colors hover:border-accent/50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-accent"><Sparkles className="h-4 w-4" aria-hidden />Live demo order</div>
              <div className="mt-1 text-base font-semibold text-ink">{live.buyerName} <RefTag refText={live.ref} /></div>
              <div className="num mt-0.5 text-sm text-muted">{n(live.qty)} kits due {fmt(live.deadline)} · {n(live.packed)} packed · last log {live.lastLogDate ? fmt(live.lastLogDate) : "none"}</div>
              {live.latestPromise?.reason && <p className="mt-2 max-w-3xl text-[13px] text-ink">{live.latestPromise.reason}</p>}
            </div>
            <div className="flex items-center gap-2">{live.latestPromise && <ChanceBadge p={live.latestPromise.pOnTime} threshold={live.threshold} />}<ArrowRight className="h-5 w-5 text-accent" aria-hidden /></div>
          </div>
        </Link>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <Card title="Active orders" subtitle="Drafts, promised and in production. Latest on-time chance from the stored promise." pad={false}
          actions={<Link href="/orders" className="text-[13px] font-medium text-accent hover:underline">All orders</Link>}>
          {d.active.length === 0 ? (
            <EmptyState icon={<PackagePlus className="h-5 w-5" />} title="No active orders" text="Create an order to check what you can safely promise." action={<LinkBtn href="/orders/new">New order</LinkBtn>} />
          ) : (
            <ul className="divide-y divide-line-soft">
              {d.active.map((o) => (
                <li key={o.id}>
                  <Link href={`/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-bg/60">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">{o.buyerName}<RefTag refText={o.ref} /><StatusBadge status={o.status} /></div>
                      <div className="num mt-0.5 text-xs text-muted">{n(o.qty)} kits · due {fmt(o.deadline)} · hubs accepted {o.assignments.accepted}/3{o.assignments.declined ? ` · ${o.assignments.declined} declined` : ""} · {n(o.packed)} packed</div>
                    </div>
                    {o.latestPromise ? <ChanceBadge p={o.latestPromise.pOnTime} threshold={o.threshold} /> : <span className="text-xs text-subtle">No promise yet</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="Waiting for hubs" subtitle="Parts asked of a hub that has not answered yet." pad={false}>
            {d.pendingDecisions.length === 0 ? <p className="px-5 py-6 text-sm text-muted">Nothing waiting.</p> : (
              <ul className="divide-y divide-line-soft">
                {d.pendingDecisions.map((p) => (
                  <li key={p.assignmentId}>
                    <Link href={`/orders/${p.orderId}#hubs`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-bg/60">
                      <span className="min-w-0 text-sm text-ink"><Hourglass className="mr-1.5 inline h-3.5 w-3.5 text-warn" aria-hidden />{p.hubName} · {n(p.qty)}<span className="block truncate text-xs text-muted">{p.buyerName} #{p.ref}</span></span>
                      <ArrowRight className="h-4 w-4 text-subtle" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {d.recentDeclines.length > 0 && (
            <Card title="Recent declines" subtitle="Each needs a new plan for that hub's part." pad={false}>
              <ul className="divide-y divide-line-soft">
                {d.recentDeclines.map((x) => (
                  <li key={x.at + x.hub}><Link href={`/orders/${x.orderId}#hubs`} className="block px-5 py-3 text-sm hover:bg-bg/60">
                    <span className="flex items-center gap-1.5 font-medium text-ink"><TriangleAlert className="h-3.5 w-3.5 text-bad" aria-hidden />Hub {x.hub} · #{x.ref}</span>
                    <span className="mt-0.5 block text-[13px] text-muted">“{x.reason}” · {fmtWhen(x.at)}</span>
                  </Link></li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Order book">
            <dl className="num grid grid-cols-3 gap-3 text-center text-sm">
              {([["Draft", d.counts.draft], ["Promised", d.counts.promised], ["In production", d.counts.in_production], ["Delivered", d.counts.delivered], ["Cancelled", d.counts.cancelled]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-bg/70 px-2 py-2.5"><dt className="text-[11px] text-muted">{k}</dt><dd className="text-lg font-semibold text-ink">{v}</dd></div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}
