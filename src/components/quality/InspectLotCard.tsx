"use client";
import { useMemo, useState } from "react";
import { Minus, Plus, CheckCircle2, XCircle } from "lucide-react";
import { Alert, Badge, Btn, Card, Field, Segmented, TextInput, useToast } from "@/components/ui";
import type { AqlValue, SpecItem } from "@/contracts";
import { planInspection, fmtAql, MAX_LOT } from "@/server/quality/aql";
import type { HubSummary, LotView } from "@/server/quality/types";
import { api, errText } from "./api";
import { HubSelect, SEV_TONE } from "./SpecItemsCard";
import { PhotoUpload } from "./PhotoUpload";

const AQL_OPTS: { value: AqlValue; label: string }[] = [{ value: 1.0, label: "1.0" }, { value: 2.5, label: "2.5" }, { value: 4.0, label: "4.0" }];

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <button type="button" aria-label={`Fewer ${label}`} onClick={() => onChange(Math.max(0, value - 1))} className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-white hover:bg-bg"><Minus className="h-4 w-4" /></button>
      <input type="number" inputMode="numeric" min={0} aria-label={label} value={value}
        onChange={(e) => { const v = parseInt(e.target.value, 10); onChange(Number.isNaN(v) ? 0 : Math.max(0, v)); }}
        className="num h-11 w-16 rounded-lg border border-line bg-white text-center text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
      <button type="button" aria-label={`More ${label}`} onClick={() => onChange(value + 1)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-line bg-white hover:bg-bg"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

const SEV_HELP = { critical: "Unsafe or unusable", major: "Buyer would likely return it", minor: "Small visible flaw" } as const;

export function InspectLotCard({ orderId, hubs, items, onSaved }: { orderId: string; hubs: HubSummary[]; items: SpecItem[]; onSaved: () => void }) {
  const toast = useToast();
  const [hubId, setHubId] = useState(hubs[0]?.id ?? "");
  const [lotSize, setLotSize] = useState<number>(200);
  const [major, setMajor] = useState<AqlValue>(2.5);
  const [minor, setMinor] = useState<AqlValue>(4.0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [inspector, setInspector] = useState("");
  const [clientEventId, setClientEventId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState<LotView | null>(null);

  const plan = useMemo(() => { try { return planInspection(lotSize, { major, minor }); } catch { return null; } }, [lotSize, major, minor]);
  const hubItems = items.filter((i) => i.hubId === hubId);
  const totals = { critical: 0, major: 0, minor: 0 };
  for (const i of hubItems) totals[i.severity] += counts[i.id] ?? 0;
  const totalFaulty = totals.critical + totals.major + totals.minor;
  const tooMany = plan ? totalFaulty > plan.sampleSize : false;

  const reset = () => { setCounts({}); setSaved(null); setErr(null); setClientEventId(crypto.randomUUID()); };

  const submit = async () => {
    if (!plan) return;
    setBusy(true); setErr(null);
    try {
      const lot = await api<LotView>("/api/inspections", { method: "POST", body: JSON.stringify({
        orderId, hubId, lotSize, aql: { major, minor }, inspectorLabel: inspector.trim() || "Hub inspection", clientEventId,
        findings: hubItems.map((i) => ({ specItemId: i.id, count: counts[i.id] ?? 0, note: null })),
      }) });
      setSaved(lot); toast(lot.result === "accepted" ? "Lot accepted" : "Lot rejected", "info"); onSaved();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };

  if (!hubs.length) return null;

  if (saved) {
    const ok = saved.result === "accepted";
    return (
      <Card title="Inspection result" subtitle={`${saved.hubName}: ${saved.plan.sampleSize} pieces checked from a batch of ${saved.plan.lotSize}`}>
        <div className={`flex items-center gap-3 rounded-xl px-4 py-4 ${ok ? "bg-ok-50 text-ok" : "bg-bad-50 text-bad"}`}>
          {ok ? <CheckCircle2 className="h-8 w-8 shrink-0" aria-hidden /> : <XCircle className="h-8 w-8 shrink-0" aria-hidden />}
          <div><div className="text-xl font-semibold">{ok ? "Batch passed" : "Batch failed"}</div><div className="text-[13px]">{ok ? "Faulty pieces stayed within the limits." : "Too many faulty pieces for this batch size."} Reasons:</div></div>
        </div>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink">{saved.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        <div className="mt-4"><PhotoUpload lot={saved} onUploaded={onSaved} /></div>
        <div className="mt-4"><Btn onClick={reset}>Check another batch</Btn></div>
      </Card>
    );
  }

  return (
    <Card title="Check a batch" subtitle="1. Choose the hub and batch size. 2. Check the number of pieces shown. 3. Count the faulty pieces.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Hub"><HubSelect hubs={hubs} value={hubId} onChange={(v) => { setHubId(v); setCounts({}); }} /></Field>
        <Field label="Batch size (pieces ready to ship)">
          <input type="number" inputMode="numeric" min={2} max={MAX_LOT} value={Number.isFinite(lotSize) ? lotSize : ""}
            onChange={(e) => setLotSize(parseInt(e.target.value, 10))}
            className="num h-11 w-full rounded-lg border border-line bg-white px-2.5 text-base focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
        </Field>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Strictness for major faults (AQL)</span>
          <Segmented ariaLabel="AQL major" value={major} onChange={setMajor} options={AQL_OPTS} />
        </div>
        <div>
          <span className="mb-1.5 block text-[13px] font-medium text-ink">Strictness for minor faults (AQL)</span>
          <Segmented ariaLabel="AQL minor" value={minor} onChange={setMinor} options={AQL_OPTS} />
        </div>
      </div>
      <p className="mt-2 text-[12px] text-muted">Use the level agreed with the buyer. A lower number is stricter.</p>

      <div className="mt-4 rounded-xl border border-accent/20 bg-accent-50 p-4">
        {plan ? (
          <>
            <div className="text-[13px] text-accent-600">From the ISO 2859-1 sampling standard (normal inspection, level II, code letter {plan.codeLetter})</div>
            <div className="mt-1 text-2xl font-semibold text-ink">Check {plan.sampleSize} piece{plan.sampleSize === 1 ? "" : "s"}{plan.sampleSize === plan.lotSize ? " (every piece)" : ""}</div>
            <div className="mt-1 text-[13px] text-muted">Pick them at random from the whole batch, not only from the top.</div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[13px]">
              {(["critical", "major", "minor"] as const).map((k) => (
                <div key={k} className="rounded-lg bg-white px-2 py-2 ring-1 ring-line">
                  <div className="font-semibold capitalize text-ink">{k}</div>
                  <div className="text-[11px] leading-tight text-muted">{SEV_HELP[k]}</div>
                  <div className="num mt-1.5 text-ok">Pass with up to {plan.accept[k]}</div>
                  <div className="num text-bad">Fail at {plan.reject[k]} or more</div>
                  <div className={`num mt-1 text-[12px] font-semibold ${totals[k] >= plan.reject[k] ? "text-bad" : "text-ok"}`}>Found so far: {totals[k]}</div>
                  <div className="text-[11px] text-subtle">{k === "critical" ? "Our policy: zero tolerance" : `AQL ${fmtAql(plan.aql[k])}`}</div>
                </div>
              ))}
            </div>
            {plan.notes.length > 0 && <ul className="mt-2 list-disc pl-4 text-[12px] text-muted">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </>
        ) : <div className="text-sm text-bad">Enter a lot size from 2 to {MAX_LOT.toLocaleString("en-IN")}.</div>}
      </div>

      {plan && (
        <div className="mt-5">
          <div className="mb-2 text-[13px] font-semibold text-ink">Faulty pieces found in the sample</div>
          <p className="mb-3 text-[12px] text-muted">Count each faulty piece once, under its most serious defect.</p>
          {hubItems.length === 0 ? (
            <Alert tone="info" title="Nothing to check is listed for this hub yet">Add the faults to look for in “What to check” below. Until then the batch can only be recorded with zero faults.</Alert>
          ) : (
            <ul className="space-y-2">
              {hubItems.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                  <div className="min-w-0"><Badge tone={SEV_TONE[i.severity]}>{i.severity}</Badge> <span className="text-sm text-ink">{i.label}</span></div>
                  <Stepper label={i.label} value={counts[i.id] ?? 0} onChange={(v) => setCounts((c) => ({ ...c, [i.id]: v }))} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 text-[13px] text-muted num">Critical {totals.critical} · Major {totals.major} · Minor {totals.minor}</div>
          {tooMany && <div className="mt-2"><Alert tone="warn" title="More faulty pieces than pieces checked">You only check {plan.sampleSize} pieces.</Alert></div>}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Inspected by (role or team, no personal names needed)"><TextInput value={inspector} maxLength={60} placeholder="e.g. Hub A quality check" onChange={(e) => setInspector(e.target.value)} className="h-11" /></Field>
          </div>
          {err && <div className="mt-3"><Alert title="Not saved">{err}</Alert></div>}
          <div className="mt-4 flex items-center gap-2">
            <Btn onClick={submit} disabled={busy || tooMany || !hubId} className="h-11 px-5">{busy ? "Saving…" : "Record inspection"}</Btn>
            <span className="text-[12px] text-subtle">You can add photos after saving.</span>
          </div>
        </div>
      )}
    </Card>
  );
}
