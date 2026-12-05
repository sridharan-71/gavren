"use client";
import { useEffect, useState } from "react";
import { Alert, Badge, Card, PageHeader, Skeleton, SynthBanner } from "@/components/ui";
import type { ReliabilityRecord, ReliabilitySummary } from "@/contracts";
import { api, errText, fmtDay, pct } from "@/components/quality/api";

const ci = (w: [number, number] | null) => (w ? `95% range ${pct(w[0])}–${pct(w[1])}` : "Not enough data");

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-4 shadow-[var(--shadow-card)]">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-ink num">{value}</div>
      <div className="mt-0.5 text-[12px] text-subtle">{sub}</div>
    </div>
  );
}

export function ReliabilityView() {
  const [data, setData] = useState<{ records: ReliabilityRecord[]; summary: ReliabilitySummary } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<{ records: ReliabilityRecord[]; summary: ReliabilitySummary }>("/api/reliability").then(setData).catch((e) => setErr(errText(e))); }, []);

  return (
    <div className="space-y-5">
      <PageHeader title="Delivery track record" subtitle="How often we kept our promises, and whether our forecasts can be trusted." />
      {data?.summary.synthetic && <SynthBanner />}
      {err && <Alert title="Could not load the reliability record">{err}</Alert>}
      {!data && !err && <Skeleton className="h-40" />}
      {data && (() => {
        const s = data.summary;
        return (
          <>
            <PlainAnswers records={data.records} summary={s} />
            <h2 className="pt-2 text-lg font-semibold text-ink">The numbers behind it</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Orders closed" value={`${s.closed} of ${s.orders}`} sub="Closed = delivery recorded" />
              <Stat label="Delivered on time and in full" value={pct(s.onTime.rate)} sub={ci(s.onTime.wilson95)} />
              <Stat label="Defective pieces in inspections" value={pct(s.defects.rate, 1)} sub={ci(s.defects.wilson95)} />
              <Stat label="Brier score (lower is better)" value={s.brier === null ? "—" : s.brier.toFixed(3)} sub={s.brier === null ? "Shown after 5 closed orders" : "0 = perfect; 0.25 = always saying 50%"} />
            </div>

            <Card title="Calibration" subtitle="When we said a chance of X, how often were we on time?">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[12px] text-muted"><th className="py-1.5">Promised chance</th><th>Orders</th><th>Average promised</th><th>Actually on time</th><th className="hidden sm:table-cell">Promised vs actual</th></tr></thead>
                <tbody className="divide-y divide-line-soft">
                  {s.calibration.map((c) => (
                    <tr key={c.bin[0]} className="num">
                      <td className="py-2">{pct(c.bin[0])}–{pct(c.bin[1])}{c.bin[1] < 1 ? " (not incl.)" : ""}</td>
                      <td>{c.n}</td>
                      <td>{pct(c.meanPromised)}</td>
                      <td>{pct(c.observedOnTime)}</td>
                      <td className="hidden w-48 sm:table-cell">
                        {c.n > 0 && (
                          <div className="space-y-1" aria-hidden>
                            <div className="h-1.5 rounded bg-line-soft"><div className="h-1.5 rounded bg-subtle" style={{ width: pct(c.meanPromised) }} /></div>
                            <div className="h-1.5 rounded bg-line-soft"><div className="h-1.5 rounded bg-accent" style={{ width: pct(c.observedOnTime) }} /></div>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 flex gap-4 text-[12px] text-muted">
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-4 rounded bg-subtle" />Average promised</span>
                <span className="flex items-center gap-1.5"><span className="h-1.5 w-4 rounded bg-accent" />Actually on time</span>
              </div>
              <p className="mt-2 text-[12px] text-subtle">With few orders per group these numbers move a lot. Orders promised below 50% are not in any group but count in the Brier score.</p>
            </Card>

            <Card title="Orders" pad={false}>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead><tr className="border-b border-line-soft text-left text-[12px] text-muted"><th className="px-4 py-2">Due</th><th>Promised chance</th><th>Delivered</th><th>Qty delivered / ordered</th><th>On time</th><th>Inspected</th><th>Defective</th></tr></thead>
                  <tbody className="divide-y divide-line-soft">
                    {data.records.map((r) => (
                      <tr key={r.orderId} className="num">
                        <td className="px-4 py-2">{fmtDay(r.deadline)}</td>
                        <td>{pct(r.promisedPOnTime)}</td>
                        <td>{r.deliveredOn ? fmtDay(r.deliveredOn) : "Open"}</td>
                        <td>{r.qtyDelivered ?? "—"} / {r.promisedQty}</td>
                        <td>{r.onTime === null ? <Badge>Open</Badge> : r.onTime ? <Badge tone="ok">Yes</Badge> : <Badge tone="bad">No</Badge>}</td>
                        <td>{r.unitsInspected}</td>
                        <td>{r.defectsFound}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        );
      })()}

      <Card title="How these numbers are worked out">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink">
          <li><b>Closed order:</b> an order with a recorded delivery. Open orders are listed but not counted.</li>
          <li><b>On time:</b> delivered on or before the due date <i>and</i> at least the ordered quantity. Late or short counts as not on time.</li>
          <li><b>Promised chance:</b> the on-time probability of the first promise made to the buyer, not later updates.</li>
          <li><b>95% range:</b> Wilson score interval. With few orders the range is wide; that is honest, not an error.</li>
          <li><b>Defective pieces:</b> faulty pieces found ÷ pieces checked in inspected lots of closed orders (each piece counted once).</li>
          <li><b>Calibration:</b> orders grouped by promised chance (50–70%, 70–90%, 90–100%). Good promises have “actually on time” close to “average promised”.</li>
          <li><b>Brier score:</b> average of (promised chance − outcome)², where outcome is 1 for on time and 0 otherwise. Shown only from 5 closed orders.</li>
        </ul>
      </Card>
    </div>
  );
}

/** The three questions a non-specialist asks, answered in sentences from the same records. */
function PlainAnswers({ records, summary }: { records: ReliabilityRecord[]; summary: ReliabilitySummary }) {
  const closed = records.filter((r) => r.onTime !== null);
  const onTime = closed.filter((r) => r.onTime).length;
  // Same rule as the defect rate below: closed orders only.
  const inspected = closed.reduce((a, r) => a + r.unitsInspected, 0);
  const defects = closed.reduce((a, r) => a + r.defectsFound, 0);
  const promised = closed.length ? closed.reduce((a, r) => a + r.promisedPOnTime, 0) / closed.length : null;
  const actual = closed.length ? onTime / closed.length : null;
  const gap = promised !== null && actual !== null ? actual - promised : null;
  const verdict = gap === null ? null : gap < -0.1 ? "Our forecasts were too hopeful: fewer orders arrived on time than we predicted." : gap > 0.1 ? "Our forecasts were too cautious: more orders arrived on time than we predicted." : "Our forecasts matched what happened.";
  const Q = ({ q, children }: { q: string; children: React.ReactNode }) => (
    <div className="rounded-xl border border-line bg-card p-5"><h2 className="text-[15px] font-medium text-muted">{q}</h2><div className="mt-2 text-ink">{children}</div></div>
  );
  if (!closed.length) return <Q q="How often did we deliver on time?"><p className="text-[15px]">No orders have been delivered yet. The record starts with the first delivery.</p></Q>;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Q q="How often did we deliver on time?">
        <p className="num text-[28px] font-semibold leading-tight">{onTime} of {closed.length} orders</p>
        <p className="mt-1 text-[14px] text-muted">arrived on time and in full.</p>
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Each delivered order">
          {closed.map((r) => <li key={r.orderId} title={`Due ${fmtDay(r.deadline)}: ${r.onTime ? "on time" : "late or short"}`} className={`h-4 w-4 rounded-full ${r.onTime ? "bg-ok" : "bg-bad"}`}><span className="sr-only">{r.onTime ? "On time" : "Late or short"}</span></li>)}
        </ul>
      </Q>
      <Q q="How good was the quality?">
        {inspected ? <>
          <p className="num text-[28px] font-semibold leading-tight">{defects ? `1 in ${Math.round(inspected / defects)}` : "None"}</p>
          <p className="mt-1 text-[14px] text-muted">{defects ? `pieces checked had a defect (${defects} of ${inspected.toLocaleString("en-IN")} checked in delivered orders).` : `of ${inspected.toLocaleString("en-IN")} pieces checked in delivered orders had a defect.`}</p>
        </> : <p className="text-[15px]">No pieces have been inspected yet.</p>}
      </Q>
      <Q q="Were our forecasts right?">
        {promised !== null && actual !== null && <>
          <p className="text-[15px] leading-relaxed">On average we said <b>{pct(promised)}</b> chance of on time. <b>{pct(actual)}</b> actually arrived on time.</p>
          <p className="mt-2 text-[15px] font-medium">{verdict}</p>
          <p className="mt-2 text-[13px] text-muted">Based on only {closed.length} orders{summary.synthetic ? " of synthetic data" : ""}, so this can change a lot with the next few orders.</p>
        </>}
      </Q>
    </div>
  );
}
