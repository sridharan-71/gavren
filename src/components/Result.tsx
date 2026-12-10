"use client";
// Shared result views for the Promise Desk and the re-promise page.
// Display only: every number comes from the engine output unchanged.
import { useState } from "react";
import { AlertTriangle, CalendarCheck2, CalendarClock, CheckCircle2, PackageCheck, XCircle } from "lucide-react";
import { fmt, fmtLong } from "@/engine/calendar";
import type { ActualState, EngineInput, EngineOutput, Meta } from "@/engine/types";
import { exactPct, n, pct, pctShort, safeQty, verdict, verdictText, type Verdict as V } from "@/lib/display";
import { runSensitivity, useAsync } from "@/lib/useEngine";
import { fields } from "@/lib/fields";
import { metaFor } from "@/engine/scenario";
import type { LadderRow } from "@/lib/engine.worker";
import { Bars, Fan, FanLegend, Histogram, HistLegend } from "./charts";
import { Badge, Btn, Card, Disclosure, InfoTip, SectionLabel, Skeleton, Spinner } from "./ui";

const TONE: Record<V, { ring: string; text: string; bg: string; bar: string; Icon: typeof CheckCircle2; label: string }> = {
  commit: { ring: "border-ok/30", text: "text-ok", bg: "bg-ok-50", bar: "bg-ok", Icon: CheckCircle2, label: "Safe to commit" },
  counter: { ring: "border-warn/30", text: "text-warn", bg: "bg-warn-50", bar: "bg-warn", Icon: AlertTriangle, label: "Counteroffer advised" },
  decline: { ring: "border-bad/30", text: "text-bad", bg: "bg-bad-50", bar: "bg-bad", Icon: XCircle, label: "Not feasible" },
};

const fmtLongNoWd = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function hubLabels(input: EngineInput): Record<string, string> {
  const o: Record<string, string> = { Packing: "Packing desk" };
  input.hubs.forEach((h) => (o[h.name] = `${h.name} — ${h.component}`));
  return o;
}

export interface Option { id: string; label: string; detail: string; title: string }
export function options(input: EngineInput, out: EngineOutput): Option[] {
  const q = input.qty, qs = safeQty(out.qSafe);
  const o: Option[] = [{ id: "asked", title: "As requested", label: `${n(q)} kits by ${fmt(input.deadline)}`, detail: `${pct(out.pOnTime)} chance` }];
  if (qs < q) {
    o.push({ id: "qty", title: "Smaller quantity, same date", label: `${n(qs)} kits by ${fmt(input.deadline)}`, detail: `Safe at ${Math.round(input.threshold * 100)}% confidence` });
    if (out.p80) o.push({ id: "date", title: "Same quantity, later date", label: `${n(q)} kits by ${fmt(out.p80)}`, detail: `Safe at ${Math.round(input.threshold * 100)}% · likely ${fmt(out.p50)}` });
    if (out.p80 && qs > 0) o.push({ id: "split", title: "Split delivery", label: `${n(qs)} by ${fmt(input.deadline)} + ${n(q - qs)} by ${fmt(out.p80)}`, detail: "Both parts safe" });
  }
  return o;
}

/** The centrepiece: delivery assessment with probability meter. */
export function Verdict({ input, out, running, title = "Delivery assessment" }: { input: EngineInput; out: EngineOutput; running: boolean; title?: string }) {
  const v = verdict(out.pOnTime, out.qSafe, input.qty, input.threshold);
  const t = TONE[v];
  const near = v !== "commit" && out.pOnTime >= input.threshold - 0.05;
  const shown = out.pOnTime < 0.05 ? "<5%" : out.pOnTime > 0.95 ? ">95%" : `${Math.round(out.pOnTime * 20) * 5}%`;
  return (
    <section className={`overflow-hidden rounded-xl border bg-card shadow-[var(--shadow-card)] ${t.ring}`} aria-live="polite">
      <div className={`flex items-center justify-between gap-3 px-5 py-2.5 ${t.bg}`}>
        <div className={`flex items-center gap-2 text-[13px] font-semibold ${t.text}`}><t.Icon className="h-4 w-4" aria-hidden />{title}: {t.label}</div>
        <Spinner on={running} />
      </div>
      <div className="grid gap-5 p-5 md:grid-cols-[auto_1fr] md:items-center md:gap-8">
        <div className="flex items-baseline gap-2">
          <div className={`num text-[44px] font-semibold leading-none tracking-tight sm:text-5xl ${t.text}`}>{shown}</div>
          <div className="text-sm text-muted">chance</div>
        </div>
        <div className="min-w-0">
          <p className="text-[15px] leading-snug text-ink sm:text-base">
            <span className="font-semibold">{pct(out.pOnTime).replace("about ", "About ").replace("under", "Under").replace("over", "Over")}</span> chance of completing <b className="font-semibold">{n(input.qty)} kits</b> by <b className="font-semibold">{fmtLongNoWd(input.deadline)}</b>.
          </p>
          <p className="mt-1 text-[13px] text-muted">{verdictText[v].title}.{near && <> Close, but below the {Math.round(input.threshold * 100)}% bar ({exactPct(out.pOnTime)}).</>}</p>
          {v === "decline" && <p className="mt-1 text-xs text-muted">Demo negotiation policy: decline when the safe quantity is under half the order. Illustrative, not an industry rule.</p>}
          <div className="relative mt-3.5" aria-hidden>
            <div className="h-2 rounded-full bg-line-soft"><div className={`h-2 rounded-full ${t.bar}`} style={{ width: `${Math.max(1.5, out.pOnTime * 100)}%` }} /></div>
            <div className="absolute -top-1 h-4 w-0.5 bg-ink" style={{ left: `${input.threshold * 100}%` }} />
            <div className="relative mt-1.5 h-4 text-[11px] text-subtle"><span className="absolute left-0">0%</span><span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${input.threshold * 100}%` }}>Promise bar {Math.round(input.threshold * 100)}%</span><span className="absolute right-0 hidden sm:inline">100%</span></div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Three KPI cards. Technical terms live in tooltips. */
export function KpiRow({ input, out }: { input: EngineInput; out: EngineOutput }) {
  const pc = Math.round(input.threshold * 100);
  const items = [
    { Icon: PackageCheck, label: "Safe quantity", value: `${n(safeQty(out.qSafe))}`, unit: "kits", sub: `by ${fmt(input.deadline)} · exact ${n(out.qSafe)}`,
      tip: `The largest whole number of kits completed by the deadline in at least ${pc}% of ${n(input.n)} simulated runs. Shown rounded down to 50, so it stays safe.` },
    { Icon: CalendarClock, label: "Expected completion", value: fmt(out.p50), unit: "", sub: `${n(input.qty)} kits · half of runs finish by then`,
      tip: "P50: the date by which half of the simulated runs have finished the full order." },
    { Icon: CalendarCheck2, label: `${pc}% confidence date`, value: fmt(out.p80), unit: "", sub: `${n(input.qty)} kits · safe date to promise`,
      tip: `P${pc}: the date by which ${pc}% of simulated runs have finished the full order. Use this as the promise date.` },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {items.map(({ Icon, label, value, unit, sub, tip }) => (
        <div key={label} className="rounded-xl border border-line bg-card p-4 shadow-[var(--shadow-card)]">
          <div className="flex items-center gap-2 text-[13px] font-medium text-muted"><Icon className="h-4 w-4 text-subtle" aria-hidden />{label}<InfoTip text={tip} /></div>
          <div className="mt-2 flex items-baseline gap-1.5"><span className="num text-[28px] font-semibold leading-none tracking-tight text-ink">{value}</span>{unit && <span className="text-sm text-muted">{unit}</span>}</div>
          <div className="num mt-1.5 text-xs text-muted">{sub}</div>
        </div>
      ))}
    </div>
  );
}

export function Charts({ input, out, todayIndex = 0 }: { input: EngineInput; out: EngineOutput; todayIndex?: number }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Card title="Kits over time" subtitle={`Every simulated run, ${todayIndex ? "from today" : "from the production start"}. Hover for values.`}>
        <Fan curves={out.curves} days={out.days} deadlineIndex={out.deadlineIndex} qty={input.qty} todayIndex={todayIndex} />
        <FanLegend />
      </Card>
      <Card title={`Kits ready by ${fmt(input.deadline)}`} subtitle={`How many kits each of the ${n(input.n)} runs finished by the deadline.`}>
        <Histogram values={out.kitsByDeadline} qSafe={out.qSafe} qty={input.qty} />
        <HistLegend />
      </Card>
    </div>
  );
}

export function Bottleneck({ input, out }: { input: EngineInput; out: EngineOutput }) {
  const sub: Record<string, string> = {};
  input.hubs.forEach((h) => { sub[h.name] = h.stages.map((s) => s.name).join(" → "); });
  return (
    <Card title="Where production is getting delayed" subtitle={`Share of runs in which each hub finished its ${n(input.qty)}th good unit last`}>
      <Bars shares={out.bottleneck} labels={hubLabels(input)} sub={sub} />
      <p className="mt-4 text-xs leading-relaxed text-muted">This shows which hub runs out of time (ties split equally). It is not a full cause analysis.</p>
    </Card>
  );
}

export function Ladder({ rows, running, applied, onToggle, base, fromToday = false }: { rows: LadderRow[] | null; running: boolean; applied: string[]; onToggle?: (id: string) => void; base: EngineOutput; fromToday?: boolean }) {
  const singles = rows?.filter((r) => !r.combo) ?? [];
  const combos = rows?.filter((r) => r.combo) ?? [];
  const bestSingle = singles.length ? singles[0].id : null;
  const Row = ({ r }: { r: LadderRow }) => {
    const d = r.pOnTime - base.pOnTime;
    const pts = Math.round(d * 100);
    const none = pts === 0 && Math.abs(r.qSafe - base.qSafe) < 25;
    const change = none ? "No effect" : pts === 0 ? `+${n(safeQty(r.qSafe) - safeQty(base.qSafe))} safe qty` : `${pts > 0 ? "+" : ""}${pts} pts`;
    const isOn = applied.includes(r.id);
    return (
      <tr className={`border-b border-line-soft last:border-0 ${isOn ? "bg-accent-50/50" : "hover:bg-bg/60"}`}>
        <td className="py-3 pl-5 pr-3">
          <div className="text-sm text-ink">{r.label}</div>
          <div className="mt-1 flex gap-1.5">{r.id === bestSingle && <Badge tone="accent">Largest single gain</Badge>}{isOn && <Badge tone="ok">In plan</Badge>}</div>
        </td>
        <td className="px-3 py-3">
          <div className="flex items-center gap-2">
            <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-line-soft sm:block"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(2, r.pOnTime * 100)}%` }} /></div>
            <span className="num w-11 text-sm font-semibold text-ink">{pctShort(r.pOnTime)}</span>
          </div>
        </td>
        <td className="num px-3 py-3 text-right text-sm text-ink">{n(safeQty(r.qSafe))}</td>
        <td className="num px-3 py-3 text-right text-sm text-ink">{fmt(r.p80)}</td>
        <td className="px-3 py-3 text-right"><Badge tone={none ? "neutral" : d >= 0 ? "ok" : "bad"}>{change}</Badge></td>
        {onToggle && <td className="py-3 pl-3 pr-5 text-right">{!r.combo && <Btn size="sm" kind={isOn ? "secondary" : "secondary"} onClick={() => onToggle(r.id)}>{isOn ? "Remove" : "Apply"}</Btn>}</td>}
      </tr>
    );
  };
  const head = (
    <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle">
      <th className="py-2.5 pl-5 pr-3">Fix</th><th className="px-3">Delivery chance</th><th className="px-3 text-right">Safe qty</th><th className="px-3 text-right">Safe date</th><th className="px-3 text-right">Change</th>{onToggle && <th className="pr-5" />}
    </tr></thead>
  );
  return (
    <Card pad={false} title="What would help most" subtitle={`Each fix is tested on the same simulated runs (common random numbers), so differences come from the fix, not luck. 1,000 runs each${fromToday ? ", starting today" : ""}.`}
      actions={<Spinner on={running} label="Testing fixes" />}>
      {!rows ? <div className="space-y-2 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div> : (
        <>
          <div className="flex items-center gap-6 border-b border-line-soft bg-bg/60 px-5 py-2.5 text-[13px] text-muted">
            <span>Current plan, on these test runs</span>
            <span className="num font-semibold text-ink">{pctShort(base.pOnTime)}</span>
            <span className="num">safe {n(safeQty(base.qSafe))}</span>
            <span className="num">safe date {fmt(base.p80)}</span>
            <span className="ml-auto text-[12px] text-subtle">The forecast at the top uses its own 2,000 runs, so it can differ by a few points.</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px]">
              {head}
              <tbody>
                <tr><td colSpan={6} className="bg-white px-5 pb-1 pt-4"><SectionLabel>Single fixes</SectionLabel></td></tr>
                {singles.map((r) => <Row key={r.id} r={r} />)}
                {combos.length > 0 && <tr><td colSpan={6} className="bg-white px-5 pb-1 pt-5"><SectionLabel>Combinations</SectionLabel></td></tr>}
                {combos.map((r) => <Row key={r.id} r={r} />)}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line-soft px-5 py-3 text-xs leading-relaxed text-muted">Extra Sundays and extra people are proposals. They need the artisans&apos; agreement and fair pay. Gavren never schedules anyone. Chances are estimates from simulated runs, not guarantees.</p>
        </>
      )}
    </Card>
  );
}

export function WhyPanel({ input, out, meta, state }: { input: EngineInput; out: EngineOutput; meta: Record<string, Meta>; state?: ActualState }) {
  const [open, setOpen] = useState(false);
  const sens = useAsync(() => runSensitivity(input, state), [input, state], open, 50);
  const f = fields(input);
  const counts = { REPORTED: 0, PUBLIC_REFERENCE: 0, ASSUMED: 0, OBSERVED: 0 } as Record<string, number>;
  f.forEach((x) => counts[metaFor(meta, x.path).cls]++);
  const det = out.deterministic;
  const oneIn = out.pOnTime > 0 ? Math.max(1, Math.round(1 / out.pOnTime)) : null;
  return (
    <Disclosure title="Why this result?" subtitle="Plain-language reasoning, the most sensitive inputs, data quality and method" onToggle={setOpen}>
      <div className="grid gap-6 text-sm lg:grid-cols-2">
        <div className="space-y-5">
          <div>
            <SectionLabel>In one sentence</SectionLabel>
            <p className="leading-relaxed text-ink">In {n(input.n)} replays of the coming working days, {n(input.qty)} kits were ready by {fmt(input.deadline)} in {oneIn && out.pOnTime < 0.95 ? `about 1 in ${oneIn}` : pct(out.pOnTime)} of them.</p>
          </div>
          <div>
            <SectionLabel>Average plan vs simulation</SectionLabel>
            <p className="leading-relaxed text-ink">An average-based plan (every input at its mean) makes <b className="num">{n(det.kitsByDeadline)}</b> kits by the deadline and finishes on <b>{fmt(det.finishDate)}</b>. {det.kitsByDeadline >= input.qty ? "The average looks safe, but" : "Even the average is late, and"} day-to-day variation in attendance, speed and rejects means the order completes {out.p50 && det.finishDate && out.p50 > det.finishDate ? "later than that in most replays" : "around that date in a typical replay"}.</p>
          </div>
          <div>
            <SectionLabel>Input quality</SectionLabel>
            <div className="flex flex-wrap gap-2">
              <Badge tone="ok">{counts.REPORTED} reported</Badge><Badge tone="accent">{counts.PUBLIC_REFERENCE} public ref</Badge><Badge tone="warn">{counts.ASSUMED} assumed</Badge><Badge tone="info">{counts.OBSERVED} observed</Badge>
            </div>
            {counts.ASSUMED > f.length / 2 && <p className="mt-2 text-[13px] text-warn">This answer rests mostly on assumptions. Treat it as a range finder until real numbers replace them.</p>}
          </div>
        </div>
        <div className="space-y-5">
          <div>
            <SectionLabel>Most sensitive inputs</SectionLabel>
            <p className="mb-2 text-xs text-muted">Each input moved 10% down / up. Quick estimate with 500 runs, so small differences are noise.</p>
            {!sens.data ? <div className="space-y-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-7" />)}</div> : (
              <table className="w-full text-[13px]">
                <thead><tr className="text-left text-[11px] uppercase tracking-[0.06em] text-subtle"><th className="pb-1.5 font-semibold">Input</th><th className="pb-1.5 text-right font-semibold">Safe kits (−10% · now · +10%)</th></tr></thead>
                <tbody>{sens.data.slice(0, 4).map((r) => (
                  <tr key={r.label} className="border-t border-line-soft"><td className="py-1.5 pr-3 text-ink">{r.label.replace(" (-/+10%)", "")}</td><td className="num py-1.5 text-right text-ink">{n(safeQty(r.qLow))} · <b>{n(safeQty(r.qBase))}</b> · {n(safeQty(r.qHigh))}</td></tr>
                ))}</tbody>
              </table>
            )}
          </div>
          <div>
            <SectionLabel>Method</SectionLabel>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
              <dt className="text-muted">Simulation</dt><dd className="text-ink">Seeded Monte Carlo, day by day</dd>
              <dt className="text-muted">Runs</dt><dd className="num text-ink">{n(input.n)}</dd>
              <dt className="text-muted">Seed</dt><dd className="num text-ink">{input.seed}</dd>
              <dt className="text-muted">Monte Carlo error</dt><dd className="num text-ink">about ±{Math.max(1, Math.round(out.mcStdErr * 200))} points</dd>
              <dt className="text-muted">Runtime</dt><dd className="num text-ink">{out.runtimeMs} ms</dd>
            </dl>
          </div>
          <div>
            <SectionLabel>Assumptions and limits</SectionLabel>
            <ul className="list-disc space-y-1 pl-4 text-[13px] text-muted">
              <li>A unit can pass through several stages on the same day.</li>
              <li>Absences are independent day to day; festivals only via the holiday list.</li>
              <li>One material delivery per hub; rework counts as reject; one order at a time.</li>
              <li>More runs make the answer stable, not the inputs true.</li>
            </ul>
          </div>
        </div>
      </div>
      <p className="mt-6 rounded-lg border border-bad/20 bg-bad-50 px-3.5 py-2.5 text-[13px] text-bad">Gavren is a decision-support tool, not a delivery guarantee. Its forecasts are only as reliable as its inputs, assumptions, and calibration data.</p>
    </Disclosure>
  );
}

export function counterText(input: EngineInput, out: EngineOutput, customer: string, pick: string): string {
  const qs = safeQty(out.qSafe);
  const lines: Record<string, string> = {
    asked: `we can confirm ${n(input.qty)} kits by ${fmtLong(input.deadline)}.`,
    qty: `we can commit to ${n(qs)} kits by ${fmtLong(input.deadline)}.`,
    date: `we can commit to the full ${n(input.qty)} kits by ${fmtLong(out.p80)}.`,
    split: `we can deliver ${n(qs)} kits by ${fmtLong(input.deadline)} and the remaining ${n(input.qty - qs)} by ${fmtLong(out.p80)}.`,
  };
  return `Dear ${customer || "Sir/Madam"},\n\nThank you for your order of ${n(input.qty)} kits. Each piece is handmade by artisans across our village hubs, and we want to give you a date we will keep. Based on our current team and materials, ${lines[pick] ?? lines.asked}\n\nIf this works for you, we will confirm and begin production right away. We are happy to discuss options.\n\nWarm regards`;
}
