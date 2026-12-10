"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Flame, Languages, RefreshCw, Save } from "lucide-react";
import type { HubCode, LogBatchResult, Order, PackLogRow, PromiseWithDetail, StageLogRow } from "@/contracts";
import type { EngineInput } from "@/engine/types";
import { fmt, fmtLong, weekday, workingDays } from "@/engine/calendar";
import { n } from "@/lib/display";
import { api, ApiCallError, newId } from "@/lib/api";
import { Alert, Badge, Btn, Card, PageHeader, SynthBanner, useToast } from "@/components/ui";
import { RefTag } from "./bits";

const CODES: HubCode[] = ["A", "B", "C"];
type V = { present: number; done: number; rejected: number; starved: boolean };
const LBL = {
  en: { present: "Workers present", done: "Pieces finished", rej: "Pieces rejected", good: "Good pieces", starved: "Ran out of work today (waiting for material or parts)", mat: "Usable material received", packed: "Complete kits packed today", save: "Save numbers", day: "1. Choose the day", hub: "2. Choose your hub", all: "All hubs", step: "Step", saved: "Saved", fix: "Rejected cannot be more than finished." },
  ta: { present: "வந்தவர்கள்", done: "முடிந்தவை", rej: "நிராகரிப்பு", good: "நல்லவை", starved: "வேலை இல்லை", mat: "பெற்ற பொருள் (பயன்படும்)", packed: "இன்று பேக் செய்த கிட்கள்", save: "பதிவை சேமி", day: "1. நாள்", hub: "2. மையம்", all: "அனைத்தும்", step: "படி", saved: "சேமிக்கப்பட்டது", fix: "நிராகரிப்பு முடிந்தவையை விட அதிகமாக இருக்கக்கூடாது." },
};

export function LogEntry({ order, refText, input, logs, today }: { order: Order; refText: string; input: EngineInput; logs: { stages: StageLogRow[]; packs: PackLogRow[] }; today: string }) {
  const router = useRouter();
  const toast = useToast();
  const open = order.status === "promised" || order.status === "in_production";
  const days = useMemo(() => workingDays(input.start, input.horizonDays, input.holidays, input.extraWorkdays), [input]);
  const allowed = useMemo(() => days.filter((d) => d <= today), [days, today]);
  const logged = useMemo(() => [...new Set([...logs.stages.map((s) => s.date), ...logs.packs.map((p) => p.date)])].sort(), [logs]);
  const nextDay = allowed.find((d) => !logged.includes(d) && (!logged.length || d > logged[logged.length - 1])) ?? allowed[allowed.length - 1];

  const [date, setDate] = useState<string | undefined>(nextDay);
  const [hubFilter, setHubFilterState] = useState<"all" | HubCode>("all");
  // Remember the coordinator's hub on this phone, so they don't pick it every day.
  useEffect(() => {
    try { const h = localStorage.getItem("gavren.logHub"); if (h === "all" || CODES.includes(h as HubCode)) setHubFilterState(h as "all" | HubCode); } catch { /* storage unavailable */ }
  }, []);
  const setHubFilter = (h: "all" | HubCode) => { setHubFilterState(h); try { localStorage.setItem("gavren.logHub", h); } catch { /* storage unavailable */ } };
  const [lang, setLang] = useState<"en" | "ta">("en");
  const L = LBL[lang];
  const blank = (d?: string) => ({
    stages: input.hubs.map((h, hi) => h.stages.map((_, k): V => {
      const r = logs.stages.find((s) => s.date === d && s.hubCode === CODES[hi] && s.stageIndex === k);
      return r ? { present: r.present, done: r.done, rejected: r.rejected, starved: r.starved } : { present: 0, done: 0, rejected: 0, starved: false };
    })),
    material: input.hubs.map((_, hi) => logs.stages.filter((s) => s.date === d && s.hubCode === CODES[hi]).reduce((a, s) => a + s.materialUsable, 0)),
    packed: logs.packs.find((p) => p.date === d)?.packed ?? 0,
  });
  const [v, setV] = useState(() => blank(nextDay));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const [saved, setSaved] = useState<LogBatchResult | null>(null);
  // one set of request ids per distinct form content: a retry of the same numbers is recognised as a replay
  const contentKey = JSON.stringify([date, hubFilter, v]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- new ids exactly when the form content changes
  const ids = useMemo(() => ({ stage: input.hubs.map((h) => h.stages.map(() => newId())), pack: newId() }), [contentKey, input.hubs]);

  const isCorrection = !!date && logged.includes(date);
  const shown = input.hubs.map((_, hi) => hubFilter === "all" || CODES[hi] === hubFilter);
  const upd = (hi: number, k: number, key: keyof V, val: number | boolean) => setV((x) => ({ ...x, stages: x.stages.map((hs, i) => i !== hi ? hs : hs.map((s, j) => j !== k ? s : { ...s, [key]: val })) }));
  const num = (s: string) => Math.max(0, Math.round(Number(s) || 0));

  async function save() {
    if (!date) return;
    setBusy("save"); setErr(null); setSaved(null);
    const stages = input.hubs.flatMap((h, hi) => !shown[hi] ? [] : h.stages.flatMap((st, k) => {
      const off = !!st.batchWeekdays?.length && !st.batchWeekdays.includes(weekday(date));
      const hasRow = logs.stages.some((s) => s.date === date && s.hubCode === CODES[hi] && s.stageIndex === k);
      if (off && !hasRow) return [];
      const x = v.stages[hi][k];
      return [{ date, hubCode: CODES[hi], stageIndex: k, present: x.present, done: x.done, rejected: x.rejected, starved: x.starved, materialUsable: k === 0 ? v.material[hi] : 0, source: "web", clientEventId: ids.stage[hi][k] }];
    }));
    const pack = hubFilter === "all" ? { date, packed: v.packed, source: "web", clientEventId: ids.pack } : null;
    try {
      const { data, replay } = await api<LogBatchResult>(`/api/orders/${order.id}/logs`, { body: { stages, pack } });
      setSaved(data);
      toast(replay ? "Already saved" : `Log saved for ${fmt(date)}`);
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : new ApiCallError("INTERNAL", "Could not save.")); } finally { setBusy(null); }
  }

  async function repromise() {
    setBusy("re"); setErr(null);
    try {
      await api<PromiseWithDetail>(`/api/orders/${order.id}/promises`, { body: { kind: "repromise", levers: [], clientEventId: newId() } });
      router.push(`/orders/${order.id}#overview`);
    } catch (e) { setErr(e instanceof ApiCallError ? e : null); setBusy(null); }
  }

  const DOT = ["bg-amber-600", "bg-emerald-600", "bg-orange-700"];
  const inputCls = "num mt-1 h-12 w-full rounded-lg border border-line bg-white px-2 text-base text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15 disabled:opacity-50";
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/orders/${order.id}`} className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Back to order</Link>
      <PageHeader title="Today's production" subtitle={`${order.buyerName}: ${n(order.qty)} kits due ${fmt(order.deadline)}`}
        actions={<><RefTag refText={refText} /><button onClick={() => setLang(lang === "en" ? "ta" : "en")} className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-sm text-muted hover:bg-bg"><Languages className="h-4 w-4" aria-hidden />{lang === "en" ? "தமிழ்" : "English"}</button></>} />
      {order.dataOrigin === "synthetic" && <SynthBanner />}
      {!open && <Alert tone="warn" title={`This order is ${order.status.replace("_", " ")}. Logs are closed.`} />}

      {open && (
        <Card>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-[13px] font-medium text-ink">{L.day}
              <select value={date ?? ""} onChange={(e) => { setDate(e.target.value); setV(blank(e.target.value)); setSaved(null); }}
                className="mt-1 h-12 w-full rounded-lg border border-line bg-white px-2 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15">
                {[...allowed].reverse().slice(0, 40).map((d) => <option key={d} value={d}>{fmtLong(d)}{logged.includes(d) ? " (logged)" : ""}</option>)}
              </select>
            </label>
            <div>
              <div className="text-[13px] font-medium text-ink">{L.hub}</div>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {[{ value: "all" as const, label: L.all }, ...CODES.slice(0, input.hubs.length).map((c, i) => ({ value: c, label: input.hubs[i].name }))].map((o) => (
                  <button key={o.value} type="button" aria-pressed={hubFilter === o.value} onClick={() => setHubFilter(o.value)}
                    className={`min-h-12 rounded-lg border px-3 text-left text-[15px] font-medium ${hubFilter === o.value ? "border-accent bg-accent-50 text-ink ring-1 ring-accent" : "border-line bg-white text-muted hover:text-ink"}`}>{o.label}</button>
                ))}
              </div>
            </div>
          </div>
          {!date && <p className="mt-3 text-sm text-muted">Production has not started yet (starts {fmt(input.start)}).</p>}
          {isCorrection && <p className="mt-3 text-[13px] text-warn">This day is already logged. Saving replaces the numbers shown (a correction is recorded in the activity log).</p>}
        </Card>
      )}

      {open && date && input.hubs.map((h, hi) => shown[hi] && (
        <Card key={h.name} title={<span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${DOT[hi % 3]}`} aria-hidden />{h.name}</span>} subtitle={h.component}>
          <div className="space-y-4">
            {h.stages.map((st, k) => {
              const off = !!st.batchWeekdays?.length && !st.batchWeekdays.includes(weekday(date));
              const x = v.stages[hi][k];
              const team = st.batchWeekdays?.length ? Math.max(1, st.artisans) : st.artisans + st.trainees;
              return (
                <fieldset key={st.name} disabled={off} className={`rounded-xl border border-line-soft p-3 ${off ? "bg-bg/60" : ""}`}>
                  <legend className="flex items-center gap-2 px-1 text-[15px] font-medium text-ink">{L.step} {k + 1}: {st.name}
                    {off ? <Badge tone="neutral"><Flame className="h-3 w-3" aria-hidden />No firing today</Badge> : st.batchWeekdays?.length ? <Badge tone="warn"><Flame className="h-3 w-3" aria-hidden />Firing day</Badge> : <span className="text-xs font-normal text-muted">team {team}</span>}
                  </legend>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex flex-col justify-end text-xs text-muted">{L.present}<input type="number" inputMode="numeric" min={0} max={team} value={x.present} onChange={(e) => upd(hi, k, "present", num(e.target.value))} className={inputCls} /></label>
                    <label className="flex flex-col justify-end text-xs text-muted">{L.done}<input type="number" inputMode="numeric" min={0} value={x.done} onChange={(e) => upd(hi, k, "done", num(e.target.value))} className={inputCls} /></label>
                    <label className="flex flex-col justify-end text-xs text-muted">{L.rej}<input type="number" inputMode="numeric" min={0} value={x.rejected} onChange={(e) => upd(hi, k, "rejected", num(e.target.value))} className={`${inputCls} ${x.rejected > x.done ? "border-bad" : ""}`} /></label>
                  </div>
                  {x.rejected > x.done ? <p className="mt-1.5 text-sm font-medium text-bad">{L.fix}</p>
                    : x.done > 0 && <p className="num mt-1.5 text-sm text-ok">{L.good}: <b>{x.done - x.rejected}</b></p>}
                  <label className="mt-2 inline-flex min-h-10 items-center gap-2 text-sm text-muted"><input type="checkbox" className="h-5 w-5 accent-[#4f46e5]" checked={x.starved} onChange={(e) => upd(hi, k, "starved", e.target.checked)} />{L.starved}</label>
                </fieldset>
              );
            })}
            {h.material.deliveryQty > 0 && (
              <label className="flex items-center justify-between gap-3 text-sm text-muted">{L.mat}
                <input type="number" inputMode="numeric" min={0} value={v.material[hi]} onChange={(e) => setV((y) => ({ ...y, material: y.material.map((m, i) => (i === hi ? num(e.target.value) : m)) }))} className={`${inputCls} mt-0 w-28`} />
              </label>
            )}
          </div>
        </Card>
      ))}

      {open && date && hubFilter === "all" && (
        <Card>
          <label className="flex items-center justify-between gap-3 text-sm font-medium text-ink">{L.packed}
            <input type="number" inputMode="numeric" min={0} value={v.packed} onChange={(e) => setV({ ...v, packed: num(e.target.value) })} className={`${inputCls} mt-0 w-28`} />
          </label>
        </Card>
      )}

      {err && <Alert title={err.message} items={err.details.map((d) => d.message)} />}
      {saved && saved.warnings.length === 0 && <Alert tone="ok" title={`${L.saved}: ${date ? fmtLong(date) : ""}`}>The numbers are stored. You can change them any time by choosing this day again.</Alert>}
      {saved && saved.warnings.length > 0 && <Alert tone="warn" title="Saved, with notes" items={saved.warnings} />}
      {open && date && (
        <div className="sticky bottom-20 z-10 flex flex-col gap-2 rounded-xl border border-line bg-white/95 p-3 shadow-[var(--shadow-pop)] backdrop-blur sm:flex-row lg:bottom-4">
          <Btn className="h-12 flex-1 text-base" disabled={!!busy || v.stages.some((hs, hi) => shown[hi] && hs.some((s) => s.rejected > s.done))} onClick={save}><Save className="h-5 w-5" aria-hidden />{busy === "save" ? "Saving…" : `${L.save} · ${fmt(date)}`}</Btn>
          {(saved || logged.length > 0) && <Btn kind="secondary" className="h-12" disabled={!!busy} onClick={repromise}><RefreshCw className="h-4 w-4" aria-hidden />{busy === "re" ? "Updating…" : "Update delivery forecast"}</Btn>}
        </div>
      )}
      <p className="text-center text-xs text-subtle">Numbers are for the whole group at each step. No one is tracked or ranked individually.</p>

      {logged.length > 0 && (
        <Card title="Logged days" subtitle="First stage per hub: done (rejected). Frozen as fact." pad={false}>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-white"><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle"><th className="py-2 pl-5">Day</th>{input.hubs.map((h) => <th key={h.name} className="px-2 text-right">{h.name}</th>)}<th className="pr-5 text-right">Packed</th></tr></thead>
              <tbody>{[...logged].reverse().map((d) => (
                <tr key={d} className="border-b border-line-soft last:border-0">
                  <td className="py-2 pl-5 text-ink"><button className="hover:text-accent hover:underline" onClick={() => { if (allowed.includes(d)) { setDate(d); setV(blank(d)); } }}>{fmt(d)}</button></td>
                  {input.hubs.map((_, hi) => { const r = logs.stages.find((s) => s.date === d && s.hubCode === CODES[hi] && s.stageIndex === 0); return <td key={hi} className="num px-2 text-right text-ink">{r ? <>{r.done} <span className="text-subtle">({r.rejected})</span></> : "—"}</td>; })}
                  <td className="num pr-5 text-right font-medium text-ink">{logs.packs.find((p) => p.date === d)?.packed ?? "—"}</td>
                </tr>))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
