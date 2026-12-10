"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Calculator, Copy, RefreshCw, X } from "lucide-react";
import type { OrderDetail, PromiseWithDetail } from "@/contracts";
import { fmt } from "@/engine/calendar";
import { n, pctShort, safeQty } from "@/lib/display";
import { api, ApiCallError, newId } from "@/lib/api";
import { storedOutput } from "@/lib/promiseView";
import { runLadder, runSimulate, useAsync } from "@/lib/useEngine";
import { Bottleneck, Charts, counterText, KpiRow, Ladder, options, Verdict, WhyPanel } from "@/components/Result";
import { Alert, Badge, Btn, Card, Disclosure, EmptyState, useToast } from "@/components/ui";
import { fmtWhen } from "./bits";

export function PromiseSection({ detail }: { detail: OrderDetail }) {
  const router = useRouter();
  const toast = useToast();
  const { order } = detail;
  const latest = detail.promises[0] ?? null;
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const [pick, setPick] = useState("asked");
  const hasLogs = detail.logs.stages.length > 0 || detail.logs.packs.length > 0;
  const editable = order.status !== "delivered" && order.status !== "cancelled";

  async function compute(kind: "initial" | "repromise", levers: string[], label: string) {
    setBusy(label); setErr(null);
    try {
      const { data } = await api<PromiseWithDetail>(`/api/orders/${order.id}/promises`, { body: { kind, levers, clientEventId: newId() } });
      toast(`${kind === "repromise" ? "Re-promise" : "Promise"} saved: ${data.offerLabel}`);
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : new ApiCallError("INTERNAL", "Could not calculate.")); } finally { setBusy(null); }
  }

  if (!latest) {
    return (
      <Card>
        <EmptyState icon={<Calculator className="h-5 w-5" />} title="Feasibility not checked yet"
          text={`GAVREN simulates the coming working days ${n(detail.baseInput.n)} times with your production setup and tells you what you can safely promise.`}
          action={editable ? <Btn onClick={() => compute("initial", [], "check")} disabled={!!busy}><Calculator className="h-4 w-4" aria-hidden />{busy ? "Simulating…" : "Check feasibility"}</Btn> : undefined} />
        {err && <div className="px-5 pb-5"><Alert title={err.message} items={err.details.map((d) => d.message)} /></div>}
      </Card>
    );
  }
  return <Stored latest={latest} detail={detail} busy={busy} err={err} compute={compute} pick={pick} setPick={setPick} hasLogs={hasLogs} editable={editable} />;
}

function Stored({ latest, detail, busy, err, compute, pick, setPick, hasLogs, editable }: {
  latest: PromiseWithDetail; detail: OrderDetail; busy: string | null; err: ApiCallError | null;
  compute: (k: "initial" | "repromise", l: string[], label: string) => void; pick: string; setPick: (s: string) => void; hasLogs: boolean; editable: boolean;
}) {
  const toast = useToast();
  const out = useMemo(() => storedOutput(latest), [latest]);
  const input = latest.inputs;
  const state = latest.state ?? undefined;
  const todayIndex = latest.detail?.todayIndex ?? 0;
  const todayIso = todayIndex ? out?.days[todayIndex] : undefined;
  const ladderBase = useAsync(() => runSimulate({ ...input, n: Math.min(input.n, 1000) }, state), [latest.id], !!out && editable, 300);
  const ladder = useAsync(() => runLadder(input, latest.levers, state, todayIso), [latest.id], !!out && editable, 500);
  if (!out) return null;
  const opts = options(input, out);
  const chosen = opts.some((o) => o.id === pick) ? pick : "asked";
  const draft = counterText(input, out, detail.order.buyerName.split(",")[0].replace(/\s*\(synthetic\)/i, ""), chosen);
  const kind = latest.kind;
  const toggle = (id: string) => compute(kind, latest.levers.includes(id) ? latest.levers.filter((x) => x !== id) : [...latest.levers, id], `lever-${id}`);
  const ladderLabel = (id: string) => ladder.data?.find((r) => r.id === id)?.label ?? id;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={kind === "initial" ? "accent" : "info"}>{kind === "initial" ? "Initial promise" : `Re-promise · ${latest.loggedDays} days logged`}</Badge>
        <span className="text-xs text-muted">Calculated {fmtWhen(latest.createdAt)} · seed {latest.seed} · {n(latest.runs)} runs</span>
        <span className="ml-auto flex flex-wrap gap-2">
          {editable && <Btn size="sm" kind="secondary" disabled={!!busy} onClick={() => compute("initial", [], "initial")}><RefreshCw className="h-3.5 w-3.5" aria-hidden />{busy === "initial" ? "Simulating…" : "Recalculate from setup"}</Btn>}
          {editable && hasLogs && <Btn size="sm" disabled={!!busy} onClick={() => compute("repromise", [], "repromise")}><RefreshCw className="h-3.5 w-3.5" aria-hidden />{busy === "repromise" ? "Simulating…" : "Re-promise from logs"}</Btn>}
        </span>
      </div>
      {err && <Alert title={err.message} items={err.details.map((d) => d.message)} />}

      <Verdict title={kind === "repromise" ? "Updated assessment" : "Delivery assessment"} input={input} out={out} running={!!busy} />
      <KpiRow input={input} out={out} />
      {latest.reason && <Alert tone="info" title={kind === "repromise" ? "Why the promise changed" : "Summary"}>{latest.reason}</Alert>}
      {latest.detail?.warnings && latest.detail.warnings.length > 0 && <Alert tone="warn" title="Log gaps" items={latest.detail.warnings} />}

      {latest.levers.length > 0 && (
        <Card title="Fixes included in this promise" subtitle="Proposals only: they need the artisans' agreement and fair pay.">
          <ul className="flex flex-wrap gap-2">
            {latest.levers.map((id) => (
              <li key={id} className="flex items-center gap-2 rounded-lg bg-accent-50 px-3 py-1.5 text-sm text-ink">{ladderLabel(id)}
                {editable && <button aria-label="Remove this fix" disabled={!!busy} className="text-muted hover:text-bad" onClick={() => toggle(id)}><X className="h-4 w-4" /></button>}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="What can we offer the buyer?" subtitle={`Stored decision: ${latest.offerLabel}`}>
        <div role="radiogroup" aria-label="Offer" className="grid gap-3 sm:grid-cols-2">
          {opts.map((o) => {
            const on = chosen === o.id;
            return (
              <button key={o.id} role="radio" aria-checked={on} onClick={() => setPick(o.id)}
                className={`min-h-16 rounded-xl border p-3.5 text-left transition-colors ${on ? "border-accent bg-accent-50 ring-1 ring-accent" : "border-line hover:border-gray-300 hover:bg-bg/60"}`}>
                <div className="text-[12px] font-medium text-muted">{o.title}</div>
                <div className="num mt-1 text-[15px] font-semibold text-ink">{o.label}</div>
                <div className="mt-0.5 text-xs text-muted">{o.detail}</div>
              </button>
            );
          })}
        </div>
        <div className="mt-5 rounded-xl border border-line bg-bg/60">
          <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
            <span className="text-[13px] font-semibold text-ink">Draft reply to buyer</span>
            <Btn size="sm" kind="ghost" onClick={() => { navigator.clipboard?.writeText(draft).then(() => toast("Draft copied", "info")).catch(() => {}); }}><Copy className="h-3.5 w-3.5" aria-hidden />Copy</Btn>
          </div>
          <pre className="whitespace-pre-wrap px-4 py-3 font-sans text-[13px] leading-relaxed text-ink">{draft}</pre>
          <p className="border-t border-line-soft px-4 py-2 text-xs text-muted">GAVREN never sends messages to buyers. Copy, edit and send it yourself.</p>
        </div>
      </Card>

      {latest.detail?.learned && (
        <Card title="What the logs taught the engine" subtitle="Units per present artisan-day. New value = weighted mean of plan and logs (the plan counts as 30 artisan-days)." pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle"><th className="py-2.5 pl-5">Stage</th><th className="px-3 text-right">Planned</th><th className="px-3 text-right">Observed</th><th className="px-3 text-right">Now used</th><th className="pr-5 text-right">Weight on data</th></tr></thead>
              <tbody>
                {latest.detail.learned.map((l) => {
                  const slow = l.observed !== null && l.observed < l.prior * 0.95;
                  return (
                    <tr key={l.hub + l.stage} className="border-b border-line-soft last:border-0">
                      <td className="py-2.5 pl-5 text-ink">{l.hub} · {l.stage}</td>
                      <td className="num px-3 text-right text-muted">{l.prior.toFixed(1)}</td>
                      <td className="num px-3 text-right">{l.observed === null ? <span className="text-subtle">—</span> : <span className={slow ? "font-semibold text-bad" : "text-ink"}>{l.observed.toFixed(1)}{slow && <span className="ml-1 text-xs font-normal">({Math.round((l.observed / l.prior) * 100)}%)</span>}</span>}</td>
                      <td className="num px-3 text-right font-medium text-ink">{l.blended.toFixed(1)}</td>
                      <td className="num pr-5 text-right text-muted">{Math.round(l.weight * 100)}%</td>
                    </tr>
                  );
                })}
                {latest.detail.attendance?.map((a) => (
                  <tr key={a.hub} className="border-b border-line-soft bg-bg/50 text-muted last:border-0">
                    <td className="py-2 pl-5">{a.hub} · attendance</td><td className="num px-3 text-right">{Math.round(a.prior * 100)}%</td><td className="num px-3 text-right">{a.observed === null ? "—" : `${Math.round(a.observed * 100)}%`}</td><td className="num px-3 text-right">{Math.round(a.blended * 100)}%</td><td className="pr-5" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line-soft px-5 py-2.5 text-xs text-muted">Days marked &ldquo;ran out of work&rdquo; are not used to learn speed. Logged units are frozen as fact and never simulated again.</p>
        </Card>
      )}

      {editable && ladderBase.data && <div id="help-most" className="scroll-mt-28"><Ladder rows={ladder.data} running={ladder.running || !!busy} base={ladderBase.data} applied={latest.levers} onToggle={toggle} fromToday={kind === "repromise"} /></div>}

      <Disclosure title="Charts and reasoning" subtitle="Where production is delayed, kits over time, and why this result">
        <div className="space-y-5">
          <Bottleneck input={input} out={out} />
          <Charts input={input} out={out} todayIndex={todayIndex} />
          <WhyPanel input={input} out={out} meta={detail.configMeta} state={state} />
        </div>
      </Disclosure>

      {detail.promises.length > 1 && (
        <Card title="Promise history" subtitle="Every stored promise keeps its seed and full inputs, so it can be reproduced exactly." pad={false}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle"><th className="py-2.5 pl-5">When</th><th className="px-3">Type</th><th className="px-3">Offer</th><th className="px-3 text-right">Chance</th><th className="px-3 text-right">Safe qty</th><th className="pr-5 text-right">Safe date</th></tr></thead>
              <tbody>{detail.promises.map((p) => (
                <tr key={p.id} className="border-b border-line-soft align-top last:border-0">
                  <td className="whitespace-nowrap py-2.5 pl-5 text-[13px] text-muted">{fmtWhen(p.createdAt)}</td>
                  <td className="px-3 py-2.5"><Badge tone={p.kind === "initial" ? "accent" : "info"}>{p.kind === "initial" ? "Initial" : `Re-promise (${p.loggedDays}d)`}</Badge></td>
                  <td className="num px-3 py-2.5 text-ink">{p.offerLabel}{p.levers.length > 0 && <span className="block text-xs text-muted">{p.levers.length} fix{p.levers.length > 1 ? "es" : ""}</span>}</td>
                  <td className="num px-3 py-2.5 text-right">{pctShort(p.pOnTime)}</td>
                  <td className="num px-3 py-2.5 text-right">{n(safeQty(p.qSafe))}</td>
                  <td className="num py-2.5 pr-5 text-right">{fmt(p.p80)}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
