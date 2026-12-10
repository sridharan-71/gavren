"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Ban, CheckCircle2, ClipboardList, Factory, RefreshCw, Truck } from "lucide-react";
import type { OrderDetail, OrderStatus, PromiseWithDetail } from "@/contracts";
import { fmt, workingDays } from "@/engine/calendar";
import { n, safeQty } from "@/lib/display";
import { api, ApiCallError, newId } from "@/lib/api";
import { OrderQualityPanel } from "@/components/quality/OrderQualityPanel";
import { Alert, Btn, Card, Disclosure, InfoTip, SynthBanner, useToast } from "@/components/ui";
import { ChanceHeadline, ForecastHistory, GroupedBars, HUB_COLOR, Journey, PromiseMeter, QtyBar, chanceTone } from "@/components/viz";
import { eventText, fmtWhen, LinkBtn, RefTag, StatusBadge } from "./bits";
import { PromiseSection } from "./PromiseSection";
import { HubsSection } from "./HubsSection";

const TABS = [["overview", "Overview"], ["production", "Production"], ["quality", "Quality"], ["activity", "Activity"]] as const;
type Tab = (typeof TABS)[number][0];
// Old in-page anchors (#promise, #hubs, #log) still open the right tab.
const HASH_TO_TAB: Record<string, Tab> = { overview: "overview", promise: "overview", production: "production", hubs: "production", log: "production", quality: "quality", activity: "activity" };
const DECISION: Record<string, string> = {
  commit: "We can commit to the full order.",
  counter: "Offer the buyer a smaller quantity or a later date.",
  decline: "We cannot meet this order as asked. Talk to the buyer before committing.",
};
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

export function OrderView({ detail, today }: { detail: OrderDetail; today: string }) {
  const { order, ref, assignments, events } = detail;
  const [tab, setTab] = useState<Tab>("overview");
  useEffect(() => {
    const fromHash = () => { const t = HASH_TO_TAB[window.location.hash.slice(1)]; if (t) setTab(t); };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const choose = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };

  const accepted = assignments.filter((a) => a.status === "accepted").length;
  const allAccepted = detail.hubs.length > 0 && accepted >= detail.hubs.length;
  const step = order.status === "draft" ? 0 : order.status === "promised" ? (allAccepted ? 2 : 1) : order.status === "in_production" ? 3 : order.status === "delivered" ? 5 : 0;

  return (
    <div className="space-y-5">
      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{order.buyerName}</h1>
            <p className="num mt-1 text-[15px] text-muted">{n(order.qty)} × {order.product}. Due <b className="font-semibold text-ink">{fmt(order.deadline)}</b>.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2"><RefTag refText={ref} /><StatusBadge status={order.status} /></div>
        </div>
        {order.status !== "cancelled" && (
          <div className="rounded-xl border border-line bg-card px-3 py-4 sm:px-6">
            <Journey steps={["Order received", "Promised to buyer", "Hubs agreed", "In production", "Delivered"]} current={step} />
          </div>
        )}
        {order.dataOrigin === "synthetic" && <SynthBanner />}
      </header>

      <div role="tablist" aria-label="Order sections" className="sticky top-14 z-20 -mx-4 flex gap-1 overflow-x-auto border-b border-line bg-bg/95 px-4 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:px-0">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => choose(id)}
            className={`-mb-px inline-flex h-12 shrink-0 items-center border-b-2 px-3 text-[15px] sm:px-4 font-medium transition-colors ${tab === id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "overview" && <Overview detail={detail} allAccepted={allAccepted} accepted={accepted} goTo={choose} />}
        {tab === "production" && <Production detail={detail} today={today} />}
        {tab === "quality" && <OrderQualityPanel orderId={order.id} />}
        {tab === "activity" && (
          <Card pad={false} title="Everything that happened to this order" subtitle="Newest first. Every change is recorded and cannot be edited.">
            {events.length === 0 ? <p className="px-5 py-6 text-sm text-muted">Nothing has happened yet.</p> : (
              <ol className="relative px-5 py-4">
                <span className="absolute bottom-6 left-[27px] top-6 w-px bg-line" aria-hidden />
                {events.map((e) => (
                  <li key={e.id} className="relative flex gap-4 py-2.5">
                    <span className={`relative z-10 mt-1.5 h-3 w-3 shrink-0 rounded-full border-2 border-card ${e.type.includes("declined") ? "bg-bad" : e.type.startsWith("promise") ? "bg-accent" : e.type.startsWith("inspection") ? "bg-info" : "bg-subtle"}`} aria-hidden />
                    <div className="min-w-0">
                      <div className="text-sm text-ink">{eventText(e.type, e.payload)}</div>
                      <div className="mt-0.5 text-xs text-muted">{fmtWhen(e.createdAt)}, {e.source === "whatsapp" ? "by WhatsApp" : e.actorLabel}</div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
      </div>
      <p className="text-xs text-subtle"><Link href="/promises" className="underline">See all promises across orders</Link></p>
    </div>
  );
}

function Overview({ detail, allAccepted, accepted, goTo }: { detail: OrderDetail; allAccepted: boolean; accepted: number; goTo: (t: Tab) => void }) {
  const { order } = detail;
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const latest = detail.promises[0] ?? null;
  const previous = detail.promises[1] ?? null;
  const hasLogs = detail.logs.stages.length > 0 || detail.logs.packs.length > 0;
  const packed = detail.logs.packs.reduce((a, p) => a + p.packed, 0);
  const open = order.status === "draft" || order.status === "promised" || order.status === "in_production";

  async function move(status: OrderStatus, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(status); setErr(null);
    try {
      await api(`/api/orders/${order.id}`, { method: "PATCH", body: { status } });
      toast(status === "promised" ? "Promise confirmed" : status === "in_production" ? "Production started" : status === "delivered" ? "Marked as delivered" : "Order cancelled");
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : null); } finally { setBusy(null); }
  }
  async function updateForecast() {
    setBusy("forecast"); setErr(null);
    try {
      await api<PromiseWithDetail>(`/api/orders/${order.id}/promises`, { body: { kind: "repromise", levers: [], clientEventId: newId() } });
      toast("Delivery forecast updated");
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : new ApiCallError("INTERNAL", "Could not update the forecast.")); } finally { setBusy(null); }
  }

  // No forecast yet: the existing feasibility check is the first step.
  if (!latest) return <div className="space-y-4"><NextStep text="First, check whether we can deliver this order on time." />{<PromiseSection detail={detail} />}</div>;

  const tone = chanceTone(latest.pOnTime, order.threshold);
  const history = [...detail.promises].reverse().map((p, i) => ({ at: p.createdAt, p: p.pOnTime, label: i === 0 ? `First promise, ${shortDate(p.createdAt)}` : `Update, ${shortDate(p.createdAt)}` }));
  const next =
    order.status === "draft" ? "Tell the buyer what we can promise, then confirm it here."
    : order.status === "promised" && !allAccepted ? `Waiting for hubs to agree: ${accepted} of ${detail.hubs.length} have said yes.`
    : order.status === "promised" ? "All hubs agreed. Start production."
    : order.status === "in_production" && tone !== "ok" ? "The order is behind. Check what would help most, and tell the buyer early."
    : order.status === "in_production" ? "On track. Keep logging production every day."
    : order.status === "delivered" ? "This order is delivered and closed." : "This order is cancelled.";

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-line bg-card p-5 shadow-[var(--shadow-card)] sm:p-6" aria-labelledby="chance-h">
        <h2 id="chance-h" className="text-[15px] font-medium text-muted">Chance of delivering all {n(order.qty)} kits by {fmt(order.deadline)}</h2>
        <div className="mt-3"><ChanceHeadline p={latest.pOnTime} previous={previous?.pOnTime} threshold={order.threshold} /></div>
        <div className="mt-5"><PromiseMeter p={latest.pOnTime} previous={previous?.pOnTime} threshold={order.threshold} /></div>

        {latest.reason && (
          <div className={`mt-6 rounded-lg border-l-4 px-4 py-3 ${tone === "ok" ? "border-ok bg-ok-50" : tone === "warn" ? "border-warn bg-warn-50" : "border-bad bg-bad-50"}`}>
            <div className="text-[13px] font-semibold text-ink">{latest.kind === "repromise" ? "Why the forecast changed" : "What this means"}</div>
            <p className="mt-1 text-[15px] leading-relaxed text-ink">{latest.reason}</p>
            {latest.kind === "repromise" && tone !== "ok" && <p className="mt-1.5 text-[14px] text-ink">We may need more time or extra workers. <button className="font-medium text-accent underline" onClick={() => { const d = document.querySelector<HTMLDetailsElement>("#details details"); if (d) d.open = true; setTimeout(() => (document.getElementById("help-most") ?? document.getElementById("details"))?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}>See what would help most</button></p>}
          </div>
        )}

        <dl className="mt-6 grid gap-4 border-t border-line-soft pt-5 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] text-muted">Kits we can safely promise by the due date</dt>
            <dd className="num mt-1 text-2xl font-semibold text-ink">{n(safeQty(latest.qSafe))} <span className="text-base font-normal text-muted">of {n(order.qty)}</span></dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Likely finish date <InfoTip text="Half of the simulated futures finish by this date." /></dt>
            <dd className="mt-1 text-2xl font-semibold text-ink">{latest.p50 ? fmt(latest.p50) : "After the plan window"}</dd>
          </div>
          <div>
            <dt className="text-[13px] text-muted">Safer finish date <InfoTip text="8 out of 10 simulated futures finish by this date. Use it for promises." /></dt>
            <dd className="mt-1 text-2xl font-semibold text-ink">{latest.p80 ? fmt(latest.p80) : "After the plan window"}</dd>
          </div>
        </dl>
        <p className="mt-5 text-[15px] text-ink"><b className="font-semibold">Recommendation:</b> {DECISION[latest.decision] ?? latest.offerLabel} <span className="text-muted">({latest.offerLabel})</span></p>
        <p className="mt-2 text-xs text-muted">A forecast, not a guarantee. Calculated {fmtWhen(latest.createdAt)} from {n(latest.runs)} simulated futures{latest.loggedDays ? ` and ${latest.loggedDays} logged days of production` : ""}.</p>
      </section>

      {history.length >= 2 && (
        <Card title="How the forecast has changed" subtitle="Each point is a forecast. The dashed line is our promise level.">
          <ForecastHistory points={history} threshold={order.threshold} />
        </Card>
      )}

      {open && (
        <section className="rounded-xl border border-accent/25 bg-accent-50 p-5" aria-labelledby="next-h">
          <h2 id="next-h" className="text-[15px] font-semibold text-ink">What to do next</h2>
          <p className="mt-1 text-[15px] text-ink">{next}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {order.status === "draft" && <Btn disabled={!!busy} onClick={() => move("promised")}><CheckCircle2 className="h-4 w-4" aria-hidden />Confirm promise to buyer</Btn>}
            {order.status === "promised" && !allAccepted && <Btn onClick={() => goTo("production")}><Factory className="h-4 w-4" aria-hidden />See hub answers</Btn>}
            {order.status === "promised" && allAccepted && <Btn disabled={!!busy} onClick={() => move("in_production")}><Factory className="h-4 w-4" aria-hidden />Start production</Btn>}
            {order.status === "in_production" && <LinkBtn href={`/log/${order.id}`}><ClipboardList className="h-4 w-4" aria-hidden />Enter today&apos;s production</LinkBtn>}
            {order.status === "in_production" && hasLogs && <Btn kind="secondary" disabled={!!busy} onClick={updateForecast}><RefreshCw className="h-4 w-4" aria-hidden />{busy === "forecast" ? "Updating…" : "Update delivery forecast"}</Btn>}
            {order.status === "in_production" && <Btn kind="secondary" disabled={!!busy} onClick={() => move("delivered", `Mark this order as delivered? ${n(packed)} of ${n(order.qty)} kits are packed. Logs and forecasts will be closed.`)}><Truck className="h-4 w-4" aria-hidden />Mark delivered</Btn>}
            <Btn kind="ghost" disabled={!!busy} onClick={() => move("cancelled", "Cancel this order? This cannot be undone.")}><Ban className="h-4 w-4" aria-hidden />Cancel order</Btn>
          </div>
          {err && <div className="mt-3"><Alert title={err.message} items={err.details.map((d) => d.message)} /></div>}
        </section>
      )}

      <div id="details" className="scroll-mt-28">
        <Disclosure title="Full forecast details" subtitle="Counter-offers for the buyer, a draft reply, what would help most, and how the forecast is calculated.">
          <PromiseSection detail={detail} />
        </Disclosure>
      </div>
    </div>
  );
}

function NextStep({ text }: { text: string }) {
  return <p className="rounded-xl border border-accent/25 bg-accent-50 px-5 py-4 text-[15px] text-ink"><b className="font-semibold">Next step:</b> {text}</p>;
}

/** Good parts per hub (at its last stage), rejected parts (all stages) and complete kits packed: three different things. */
function Production({ detail, today }: { detail: OrderDetail; today: string }) {
  const { order, logs, baseInput } = detail;
  const CODES = ["A", "B", "C"] as const;
  const packed = logs.packs.reduce((a, p) => a + p.packed, 0);
  const logDates = [...new Set([...logs.stages.map((s) => s.date), ...logs.packs.map((p) => p.date)])].sort();
  const lastLog = logDates[logDates.length - 1];
  // Even pace: the share of working days (start → deadline) that have passed by the last logged day.
  const pace = useMemo(() => {
    if (!lastLog) return undefined;
    const days = workingDays(baseInput.start, baseInput.horizonDays, baseInput.holidays, baseInput.extraWorkdays).filter((d) => d <= order.deadline);
    if (!days.length) return undefined;
    return Math.round((order.qty * days.filter((d) => d <= lastLog).length) / days.length);
  }, [baseInput, order.deadline, order.qty, lastLog]);
  const hubs = baseInput.hubs.map((h, hi) => {
    const last = h.stages.length - 1;
    const rows = logs.stages.filter((s) => s.hubCode === CODES[hi]);
    const atLast = rows.filter((s) => s.stageIndex === last);
    return { code: CODES[hi], name: h.name, component: h.component, good: atLast.reduce((a, s) => a + s.done - s.rejected, 0), rejected: rows.reduce((a, s) => a + s.rejected, 0) };
  });
  const open = order.status === "promised" || order.status === "in_production";

  return (
    <div className="space-y-5">
      <Card title="Work done so far" subtitle={lastLog ? `Up to the last daily log, ${fmt(lastLog)}.` : "Nothing logged yet. Hub coordinators enter numbers once a day, on the web or by WhatsApp."}
        actions={open ? <LinkBtn href={`/log/${order.id}`} size="sm"><ClipboardList className="h-4 w-4" aria-hidden />Enter today&apos;s production</LinkBtn> : undefined}>
        <div className="space-y-6">
          <QtyBar label="Complete kits packed" value={packed} total={order.qty} tone="ok" plan={pace} planLabel={pace !== undefined ? `Even pace by ${fmt(lastLog!)}: ${n(pace)}` : undefined} />
          <div>
            <h3 className="text-[13px] font-medium text-muted">Good parts made at each hub</h3>
            <p className="mt-0.5 text-[13px] text-muted">A kit needs one part from every hub, so kits packed can only follow the slowest hub.</p>
            <div className="mt-4 space-y-5">
              {hubs.map((h) => <QtyBar key={h.name} color={HUB_COLOR[h.code]} label={h.name} sub={h.component} value={h.good} total={order.qty} second={h.rejected} secondLabel="rejected at any stage" plan={pace} planLabel={pace !== undefined ? "Even pace" : undefined} />)}
            </div>
          </div>
        </div>
      </Card>

      {logDates.length > 1 && (
        <Card title="Work done each day" subtitle="Good pieces (finished minus rejected) at each hub's first step. Hover or tap a day for numbers.">
          <GroupedBars days={logDates.slice(-10).map((d) => ({ label: fmt(d), values: Object.fromEntries(CODES.slice(0, baseInput.hubs.length).map((c) => { const r = logs.stages.find((s) => s.date === d && s.hubCode === c && s.stageIndex === 0); return [c, r ? r.done - r.rejected : 0]; })) }))}
            series={baseInput.hubs.map((h, i) => ({ key: CODES[i], label: `${h.name}, ${h.component.toLowerCase()}`, color: HUB_COLOR[CODES[i]] }))} />
        </Card>
      )}

      <section className="space-y-3" aria-labelledby="hubs-h">
        <h2 id="hubs-h" className="text-lg font-semibold text-ink">Work assigned to each hub</h2>
        <HubsSection detail={detail} />
      </section>

      {logDates.length > 0 && (
        <Card title="Daily numbers" subtitle={`Pieces finished at each hub's first stage (rejected in brackets). Today is ${fmt(today)}.`} pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-[14px]">
              <thead><tr className="border-b border-line text-left text-[12px] font-medium text-muted"><th className="py-2.5 pl-5 font-medium">Day</th>{baseInput.hubs.map((h) => <th key={h.name} className="px-2 text-right font-medium">{h.name}</th>)}<th className="pr-5 text-right font-medium">Kits packed</th></tr></thead>
              <tbody>{[...logDates].reverse().slice(0, 10).map((d) => (
                <tr key={d} className="border-b border-line-soft last:border-0">
                  <td className="py-2.5 pl-5 text-ink">{fmt(d)}</td>
                  {CODES.slice(0, baseInput.hubs.length).map((c) => {
                    const r = logs.stages.find((s) => s.date === d && s.hubCode === c && s.stageIndex === 0);
                    return <td key={c} className="num px-2 text-right text-ink">{r ? <>{r.done} <span className="text-subtle">({r.rejected})</span>{r.source === "whatsapp" && <span className="ml-1 text-[10px] text-info">WhatsApp</span>}</> : <span className="text-subtle">none</span>}</td>;
                  })}
                  <td className="num pr-5 text-right font-medium text-ink">{logs.packs.find((p) => p.date === d)?.packed ?? "none"}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
