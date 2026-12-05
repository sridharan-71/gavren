import Link from "next/link";
import { ArrowRight, ClipboardList, Hourglass, PackagePlus, TriangleAlert, CircleAlert, CheckCircle2, Package, Boxes, Hammer, ShieldAlert } from "lucide-react";
import { pageSession } from "@/server/core/page";
import { getDashboard } from "@/server/core/detail";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { Card, EmptyState, SynthBanner } from "@/components/ui";
import { fmtWhen, LinkBtn, RefTag, StatusBadge } from "@/components/core/bits";
import { chanceTone, chanceWords, Donut, GroupedBars, HUB_COLOR, KpiCard, PromiseMeter, TargetBars, toneLabel } from "@/components/viz";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const greeting = () => {
  const h = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Home() {
  const { s, db } = await pageSession();
  const d = await getDashboard(db, s.enterpriseId);
  const live = d.active.find((o) => o.id === d.liveDemoOrderId);
  const atRisk = d.active.filter((o) => o.latestPromise && o.status !== "draft" && o.latestPromise.pOnTime < o.threshold);
  const noForecast = d.active.filter((o) => !o.latestPromise);
  // A decline stops needing attention once that hub has been asked again and the order has no open decline.
  const openDeclines = d.recentDeclines.filter((x) => (d.active.find((o) => o.id === x.orderId)?.assignments.declined ?? 0) > 0);
  const attention = atRisk.length + noForecast.length + d.pendingDecisions.length + openDeclines.length;

  const { daily, hubs, hubTotals, quality } = d.charts;
  const packedTotal = d.active.reduce((a, o) => a + o.packed, 0);
  const target = hubTotals[0]?.target ?? 0;
  const dayTotals = daily.map((x) => Object.values(x.good).reduce((a, v) => a + (v ?? 0), 0));
  const lastDay = dayTotals[dayTotals.length - 1] ?? 0, prevDay = dayTotals[dayTotals.length - 2];
  const dayTrend = prevDay ? Math.round(((lastDay - prevDay) / prevDay) * 100) : null;
  let run = 0;
  const packedCumulative = daily.map((x) => (run += x.packed));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-ink">{greeting()}</h1>
          <p className="mt-1 text-[15px] text-muted">Here is how {d.enterpriseName} is doing today.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkBtn href="/log" kind="secondary"><ClipboardList className="h-4 w-4" aria-hidden />Enter production</LinkBtn>
          <LinkBtn href="/orders/new"><PackagePlus className="h-4 w-4" aria-hidden />New order</LinkBtn>
        </div>
      </header>
      {d.synthetic && <SynthBanner />}

      <a href="#attention" className={`flex items-center gap-3 rounded-xl px-4 py-3 text-[14px] ${attention ? "bg-accent-50 text-ink" : "bg-ok-50 text-ok"}`}>
        {attention ? <TriangleAlert className="h-5 w-5 shrink-0 text-accent" aria-hidden /> : <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />}
        <span className="font-semibold">{attention ? `${attention} item${attention > 1 ? "s" : ""} need${attention > 1 ? "" : "s"} your attention` : "Everything is on track"}</span>
        {attention > 0 && <span className="hidden text-muted sm:inline">Orders at risk, hubs that have not answered, and open declines.</span>}
        {attention > 0 && <ArrowRight className="ml-auto h-4 w-4 text-accent" aria-hidden />}
      </a>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key numbers">
        <KpiCard icon={<Package className="h-5 w-5 text-accent" />} tint="var(--color-accent-50)" label="Active orders" value={d.active.length} sub={`${d.counts.in_production} in production, ${d.counts.promised} promised`} />
        <KpiCard icon={<Boxes className="h-5 w-5 text-ok" />} tint="var(--color-ok-50)" label="Complete kits packed" value={n(packedTotal)} sub={target ? `of ${n(target)} needed` : undefined} spark={packedCumulative} sparkColor="var(--color-ok)" />
        <KpiCard icon={<Hammer className="h-5 w-5" style={{ color: "var(--color-hub-a)" }} />} tint="var(--color-hub-a-50)" label="Good pieces made, last logged day" value={n(lastDay)}
          sub={daily.length ? `All hubs, ${dayLabel(daily[daily.length - 1].date)}` : "Nothing logged yet"}
          trend={dayTrend === null ? null : { text: `${dayTrend >= 0 ? "↑" : "↓"} ${Math.abs(dayTrend)}% vs day before`, good: dayTrend >= 0 }} spark={dayTotals} sparkColor="var(--color-hub-a)" />
        <KpiCard icon={<ShieldAlert className={`h-5 w-5 ${atRisk.length ? "text-bad" : "text-ok"}`} />} tint={atRisk.length ? "var(--color-bad-50)" : "var(--color-ok-50)"} label="Orders at risk" value={atRisk.length} sub="Delivery chance below our promise level" />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Work done each day" subtitle="Good pieces (finished minus rejected) at each hub's first step, for orders in progress. Hover or tap a day for numbers.">
          {daily.length ? (
            <GroupedBars days={daily.map((x) => ({ label: dayLabel(x.date), values: x.good as Record<string, number> }))}
              series={hubs.map((h) => ({ key: h.code, label: `${h.name}, ${h.component.toLowerCase()}`, color: HUB_COLOR[h.code] }))} />
          ) : <p className="py-10 text-center text-[14px] text-muted">The chart fills in once hubs log their first day.</p>}
        </Card>
        <Card title="Quality checks" subtitle="Batches checked for orders in progress.">
          <Donut centerLabel="batches" segments={[{ label: "Passed", value: quality.passed, color: "var(--color-ok)" }, { label: "Failed", value: quality.failed, color: "var(--color-bad)" }]} />
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card title="Progress to target" subtitle="Finished good parts (after each hub's last step) against the kits our orders need. Kits can only be packed as fast as the slowest hub.">
          <TargetBars rows={[
            ...hubTotals.map((t) => { const h = hubs.find((x) => x.code === t.code); return { label: h?.name ?? t.code, sub: h?.component, value: t.good, target: t.target, color: HUB_COLOR[t.code] }; }),
            { label: "Complete kits packed", value: packedTotal, target, color: "var(--color-ok)" },
          ]} />
        </Card>
        {live?.latestPromise ? (
          <Link href={`/orders/${live.id}`} className="flex flex-col rounded-2xl border border-line bg-card p-5 transition-colors hover:border-accent/40 sm:p-6">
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
            <div className="mt-5"><PromiseMeter p={live.latestPromise.pOnTime} threshold={live.threshold} size="sm" /></div>
            {live.latestPromise.reason && <p className="mt-4 line-clamp-3 text-[14px] leading-relaxed text-ink">{live.latestPromise.reason}</p>}
            <span className="mt-auto inline-flex items-center gap-1 pt-3 text-[14px] font-medium text-accent">Open order<ArrowRight className="h-4 w-4" aria-hidden /></span>
          </Link>
        ) : <div />}
      </section>

      <section id="attention" aria-labelledby="att-h" className="scroll-mt-20 rounded-2xl border border-line bg-card">
        <h2 id="att-h" className="border-b border-line-soft px-5 py-4 text-[16px] font-semibold text-ink">{attention ? `Needs your attention (${attention})` : "Nothing needs your attention"}</h2>
        {attention === 0 ? (
          <p className="flex items-center gap-2 px-5 py-5 text-[15px] text-ok"><CheckCircle2 className="h-5 w-5" aria-hidden />All active orders are on track and every hub has answered.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {atRisk.map((o) => (
              <li key={`r${o.id}`}><Link href={`/orders/${o.id}`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bad-50"><TriangleAlert className="h-4 w-4 text-bad" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">{o.buyerName} may be late</span>
                  <span className="block text-[13px] text-muted">{chanceWords(o.latestPromise!.pOnTime)} chance of delivering on time, below our {Math.round(o.threshold * 100)}% promise level.</span></span>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {d.pendingDecisions.map((p) => (
              <li key={p.assignmentId}><Link href={`/orders/${p.orderId}#production`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-warn-50"><Hourglass className="h-4 w-4 text-warn" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">{p.hubName} has not answered yet</span>
                  <span className="block text-[13px] text-muted">{n(p.qty)} parts for {p.buyerName}</span></span>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {openDeclines.map((x) => (
              <li key={x.at + x.hub}><Link href={`/orders/${x.orderId}#production`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bad-50"><CircleAlert className="h-4 w-4 text-bad" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">Hub {x.hub} said no to order #{x.ref}</span>
                  <span className="block text-[13px] text-muted">&ldquo;{x.reason}&rdquo;, {fmtWhen(x.at)}</span></span>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
            {noForecast.map((o) => (
              <li key={`f${o.id}`}><Link href={`/orders/${o.id}`} className="flex items-start gap-3 px-5 py-3.5 hover:bg-bg/60">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-50"><CircleAlert className="h-4 w-4 text-accent" aria-hidden /></span>
                <span className="min-w-0 flex-1"><span className="block text-[15px] font-medium text-ink">Check if we can deliver {o.buyerName}&apos;s order</span>
                  <span className="block text-[13px] text-muted">{n(o.qty)} kits due {fmt(o.deadline)}. No forecast yet.</span></span>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-subtle" aria-hidden /></Link></li>
            ))}
          </ul>
        )}
      </section>

      <Card title="Active orders" subtitle="Every order not yet delivered, with its latest delivery forecast." pad={false}
        actions={<Link href="/orders" className="text-[14px] font-medium text-accent hover:underline">View all orders</Link>}>
        {d.active.length === 0 ? (
          <EmptyState icon={<PackagePlus className="h-5 w-5" />} title="No active orders" text="Create an order to see what you can safely promise the buyer." action={<LinkBtn href="/orders/new">New order</LinkBtn>} />
        ) : (
          <ul className="divide-y divide-line-soft">
            {d.active.map((o) => (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className="grid gap-3 px-5 py-4 hover:bg-bg/60 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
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
