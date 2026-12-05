import Link from "next/link";
import { ArrowRight, ClipboardList, Hourglass, PackagePlus, TriangleAlert, CircleAlert, CheckCircle2 } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { getDashboard } from "@/server/core/detail";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { Card, EmptyState, SynthBanner } from "@/components/ui";
import { fmtWhen, LinkBtn, RefTag, StatusBadge } from "@/components/core/bits";
import { chanceTone, chanceWords, PromiseMeter, toneLabel } from "@/components/viz";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Home() {
  const { s, db } = await pageSession();
  const d = await getDashboard(db, s.enterpriseId);
  const live = d.active.find((o) => o.id === d.liveDemoOrderId);
  const atRisk = d.active.filter((o) => o.latestPromise && o.status !== "draft" && o.latestPromise.pOnTime < o.threshold);
  const noForecast = d.active.filter((o) => !o.latestPromise);
  // A decline stops needing attention once that hub has been asked again and the order has no open decline.
  const openDeclines = d.recentDeclines.filter((x) => (d.active.find((o) => o.id === x.orderId)?.assignments.declined ?? 0) > 0);
  const attention = atRisk.length + noForecast.length + d.pendingDecisions.length + openDeclines.length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Today at a glance</h1>
          <p className="mt-1 text-[15px] text-muted">{d.enterpriseName}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkBtn href="/orders/new"><PackagePlus className="h-4 w-4" aria-hidden />New order</LinkBtn>
          <LinkBtn href="/log" kind="secondary"><ClipboardList className="h-4 w-4" aria-hidden />Enter production</LinkBtn>
        </div>
      </header>
      {d.synthetic && <SynthBanner />}

      <section aria-labelledby="att-h" className="rounded-xl border border-line bg-card">
        <h2 id="att-h" className="border-b border-line-soft px-5 py-3.5 text-[17px] font-semibold text-ink">
          {attention ? `Needs your attention (${attention})` : "Nothing needs your attention"}
        </h2>
        {attention === 0 ? (
          <p className="flex items-center gap-2 px-5 py-5 text-[15px] text-ok"><CheckCircle2 className="h-5 w-5" aria-hidden />All active orders are on track and every hub has answered.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {atRisk.map((o) => (
              <li key={`r${o.id}`}><Link href={`/orders/${o.id}`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-bad" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">{o.buyerName} may be late</span>
                  <span className="block text-[13px] text-muted">{chanceWords(o.latestPromise!.pOnTime)} chance of delivering on time, below our {Math.round(o.threshold * 100)}% promise level.</span></span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {d.pendingDecisions.map((p) => (
              <li key={p.assignmentId}><Link href={`/orders/${p.orderId}#production`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <Hourglass className="mt-0.5 h-5 w-5 shrink-0 text-warn" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">{p.hubName} has not answered yet</span>
                  <span className="block text-[13px] text-muted">{n(p.qty)} parts for {p.buyerName}</span></span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {openDeclines.map((x) => (
              <li key={x.at + x.hub}><Link href={`/orders/${x.orderId}#production`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-bad" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">Hub {x.hub} said no to order #{x.ref}</span>
                  <span className="block text-[13px] text-muted">&ldquo;{x.reason}&rdquo;, {fmtWhen(x.at)}</span></span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {noForecast.map((o) => (
              <li key={`f${o.id}`}><Link href={`/orders/${o.id}`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">Check if we can deliver {o.buyerName}&apos;s order</span>
                  <span className="block text-[13px] text-muted">{n(o.qty)} kits due {fmt(o.deadline)}. No forecast yet.</span></span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
          </ul>
        )}
      </section>

      {live?.latestPromise && (
        <Link href={`/orders/${live.id}`} className="block rounded-xl border border-line bg-card p-5 transition-colors hover:border-accent/40 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-accent">Demo order to explore</p>
              <h2 className="mt-1 text-[17px] font-semibold text-ink">{live.buyerName} <RefTag refText={live.ref} /></h2>
              <p className="num mt-0.5 text-[14px] text-muted">{n(live.qty)} kits due {fmt(live.deadline)}. {n(live.packed)} packed so far.</p>
            </div>
            <div className="text-right">
              <div className={`num text-3xl font-semibold ${chanceTone(live.latestPromise.pOnTime, live.threshold) === "ok" ? "text-ok" : chanceTone(live.latestPromise.pOnTime, live.threshold) === "warn" ? "text-warn" : "text-bad"}`}>{chanceWords(live.latestPromise.pOnTime)}</div>
              <div className="text-[13px] text-muted">chance on time, {toneLabel(chanceTone(live.latestPromise.pOnTime, live.threshold)).toLowerCase()}</div>
            </div>
          </div>
          <div className="mt-4"><PromiseMeter p={live.latestPromise.pOnTime} threshold={live.threshold} size="sm" /></div>
          {live.latestPromise.reason && <p className="mt-4 text-[14px] leading-relaxed text-ink">{live.latestPromise.reason}</p>}
          <span className="mt-3 inline-flex items-center gap-1 text-[14px] font-medium text-accent">Open order<ArrowRight className="h-4 w-4" aria-hidden /></span>
        </Link>
      )}

      <Card title="Active orders" subtitle="Every order not yet delivered, with its latest delivery forecast." pad={false}
        actions={<Link href="/orders" className="text-[14px] font-medium text-accent hover:underline">All orders</Link>}>
        {d.active.length === 0 ? (
          <EmptyState icon={<PackagePlus className="h-5 w-5" />} title="No active orders" text="Create an order to see what you can safely promise the buyer." action={<LinkBtn href="/orders/new">New order</LinkBtn>} />
        ) : (
          <ul className="divide-y divide-line-soft">
            {d.active.map((o) => (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className="grid gap-3 px-5 py-4 hover:bg-bg/60 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-ink">{o.buyerName}<StatusBadge status={o.status} /></div>
                    <div className="num mt-0.5 text-[13px] text-muted">{n(o.qty)} kits due {fmt(o.deadline)}. Hubs agreed: {o.assignments.accepted} of 3. Packed: {n(o.packed)}.</div>
                  </div>
                  {o.latestPromise ? (
                    <div>
                      <div className="mb-1.5 flex justify-between text-[13px]"><span className="text-muted">Chance on time</span><b className="num text-ink">{chanceWords(o.latestPromise.pOnTime)}</b></div>
                      <PromiseMeter p={o.latestPromise.pOnTime} threshold={o.threshold} size="sm" />
                    </div>
                  ) : <span className="text-[13px] text-muted">No forecast yet</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="num text-[13px] text-muted">All orders: {d.counts.draft} new, {d.counts.promised} promised, {d.counts.in_production} in production, {d.counts.delivered} delivered, {d.counts.cancelled} cancelled.</p>
    </div>
  );
}
