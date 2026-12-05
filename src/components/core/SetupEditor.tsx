"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Factory, RotateCcw, Save } from "lucide-react";
import { getPath, setPath } from "@/lib/store";
import { api, ApiCallError } from "@/lib/api";
import type { EngineConfig } from "@/contracts";
import type { EngineInput } from "@/engine/types";
import { fields, type Field } from "@/lib/fields";
import { metaFor } from "@/engine/scenario";
import type { DataClass, Meta, Range, Tri } from "@/engine/types";
import { Alert, Badge, Btn, Card, ClassBadge, CLS_LABEL, Disclosure, Field as FieldWrap, NumInput, PageHeader, SynthBanner, useToast } from "@/components/ui";
import { validateEngineInput } from "@/engine/validate";

const CLASSES: DataClass[] = ["REPORTED", "PUBLIC_REFERENCE", "ASSUMED", "OBSERVED"];
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SECTIONS = ["Workforce", "Production", "Quality", "Materials", "Schedule"] as const;
type Section = (typeof SECTIONS)[number];

function sectionOf(path: string): Section {
  if (path.includes(".material.")) return "Materials";
  if (path.endsWith(".rate")) return "Production";
  if (path.endsWith(".reject")) return "Quality";
  if (path.endsWith(".batchWeekdays")) return "Schedule";
  return "Workforce";
}

/** Quick per-field check so the bad box turns red (the full check is validateEngineInput). */
function invalid(f: Field, v: unknown): boolean {
  if (f.kind === "tri") { const t = v as Tri; return !(t.min >= 0 && t.min <= t.likely && t.likely <= t.max); }
  if (f.kind === "range") { const r = v as Range; return !(r.min >= 0 && r.min <= r.max && r.max <= 1); }
  if (f.kind === "share") { const x = v as number; return !(x >= 0 && x <= 1); }
  if (f.kind === "int") { const x = v as number; return !(Number.isInteger(x) && x >= 0); }
  return false;
}

interface S { input: EngineInput; meta: Record<string, Meta> }

export function SetupEditor({ initial }: { initial: EngineConfig }) {
  const router = useRouter();
  const toast = useToast();
  const [s, setS] = useState<S>({ input: initial.input, meta: initial.meta });
  const set = (f: (x: S) => S) => setS(f);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const dirty = useMemo(() => JSON.stringify(s) !== JSON.stringify({ input: initial.input, meta: initial.meta }), [s, initial]);
  async function save() {
    setBusy(true); setErr(null);
    try {
      await api<EngineConfig>("/api/config", { method: "PUT", body: { input: s.input, meta: s.meta } });
      toast("Production setup saved");
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : new ApiCallError("INTERNAL", "Could not save.")); } finally { setBusy(false); }
  }
  const fs = fields(s.input);
  const change = (path: string, v: unknown) => set((st) => ({ ...st, input: setPath(st.input, path, v) }));
  const changeMeta = (path: string, patch: Partial<Meta>) => set((st) => ({ ...st, meta: { ...st.meta, [path]: { ...metaFor(st.meta, path), ...patch } } }));
  const errors = validateEngineInput(s.input);
  const assumed = fs.filter((f) => metaFor(s.meta, f.path).cls === "ASSUMED").length;

  const row = (f: Field) => <InputRow key={f.path} f={f} value={getPath(s.input, f.path)} meta={metaFor(s.meta, f.path)} onChange={(v) => change(f.path, v)} onMeta={(p) => changeMeta(f.path, p)} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Production Setup" subtitle="Configure hub capacity, workforce, materials and production assumptions."
        actions={<Badge tone={assumed > fs.length / 2 ? "warn" : "ok"} className="px-2.5 py-1 text-[12px]">{assumed} of {fs.length} inputs still assumed</Badge>} />
      <SynthBanner />
      <Alert title="These inputs are impossible. Fix them before saving:" items={errors} />
      {err && <Alert title={err.message} items={err.details.map((d) => d.message)} />}
      <div className="rounded-xl border border-line bg-card px-5 py-3.5 text-[13px] text-muted shadow-[var(--shadow-card)]">
        Every number carries a <b className="font-semibold text-ink">data class</b>:
        <span className="mx-1.5 inline-flex flex-wrap gap-1.5 align-middle">{CLASSES.map((c) => <ClassBadge key={c} cls={c} />)}</span>
        — reported by the sponsor, from a public source, assumed by us, or observed in Gavren&apos;s own daily logs. Replace assumed values with real ones as soon as they are known. Ranges are min / usual / max.
      </div>

      {s.input.hubs.map((hub, hi) => {
        const own = fs.filter((f) => f.path.startsWith(`hubs.${hi}.`));
        const counts = CLASSES.map((c) => [c, own.filter((f) => metaFor(s.meta, f.path).cls === c).length] as const).filter(([, k]) => k > 0);
        return (
          <details key={hub.name} open={hi === 0} className="group rounded-xl border border-line bg-card shadow-[var(--shadow-card)]">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-5 py-4 hover:bg-bg/60">
              <ChevronRight className="chev h-4 w-4 text-muted transition-transform" aria-hidden />
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-50 text-accent"><Factory className="h-4.5 w-4.5" aria-hidden /></div>
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-ink">{hub.name} — {hub.component}</div>
                <div className="text-[13px] text-muted">{hub.stages.map((x) => x.name).join(" → ")} · {hub.stages.reduce((a, x) => a + (x.batchWeekdays?.length ? 0 : x.artisans), 0)} artisans</div>
              </div>
              <div className="flex flex-wrap gap-1.5">{counts.map(([c, k]) => <Badge key={c} tone={c === "ASSUMED" ? "warn" : c === "REPORTED" ? "ok" : c === "OBSERVED" ? "info" : "accent"}>{k} {CLS_LABEL[c].toLowerCase()}</Badge>)}</div>
            </summary>
            <div className="border-t border-line-soft">
              {SECTIONS.map((sec) => {
                const list = own.filter((f) => sectionOf(f.path) === sec);
                if (!list.length) return null;
                return (
                  <div key={sec} className="border-b border-line-soft last:border-0">
                    <div className="bg-bg/60 px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">{sec}</div>
                    <div className="divide-y divide-line-soft">{list.map(row)}</div>
                  </div>
                );
              })}
            </div>
          </details>
        );
      })}

      <Card title="Packing" subtitle="Where one part from every hub becomes a kit." pad={false}>
        <div className="divide-y divide-line-soft">{fs.filter((f) => f.path === "packRate").map(row)}</div>
      </Card>

      <Disclosure title="Advanced: calendar and simulation" subtitle="Holidays, opened Sundays, number of runs and the random seed">
        <div className="grid gap-5 md:grid-cols-2">
          <FieldWrap label="Holidays (one date per line)">
            <textarea rows={5} value={s.input.holidays.join("\n")} onChange={(e) => set((st) => ({ ...st, input: { ...st.input, holidays: e.target.value.split(/\s+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) } }))}
              className="w-full rounded-lg border border-line p-2.5 font-mono text-xs focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
          </FieldWrap>
          <FieldWrap label="Sundays opened as working days">
            <textarea rows={5} value={s.input.extraWorkdays.join("\n")} onChange={(e) => set((st) => ({ ...st, input: { ...st.input, extraWorkdays: e.target.value.split(/\s+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)) } }))}
              className="w-full rounded-lg border border-line p-2.5 font-mono text-xs focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
          </FieldWrap>
          <FieldWrap label="Simulation runs"><NumInput value={s.input.n} step={500} min={500} max={5000} onChange={(v) => set((st) => ({ ...st, input: { ...st.input, n: Math.min(5000, Math.max(200, Math.round(v))) } }))} className="w-32" /></FieldWrap>
          <FieldWrap label="Random seed"><NumInput value={s.input.seed} onChange={(v) => set((st) => ({ ...st, input: { ...st.input, seed: Math.round(v) } }))} className="w-40" /></FieldWrap>
          <FieldWrap label="Forecast horizon (working days)"><NumInput value={s.input.horizonDays} step={10} min={20} max={400} onChange={(v) => set((st) => ({ ...st, input: { ...st.input, horizonDays: Math.round(v) } }))} className="w-32" /></FieldWrap>
        </div>
        <p className="mt-4 text-xs text-muted">The same seed and inputs always give the same result. More runs make answers more stable, not more true.</p>
      </Disclosure>
      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/95 p-3 shadow-[var(--shadow-pop)] backdrop-blur lg:bottom-4">
        <span className="mr-auto text-[13px] text-muted">{dirty ? "Unsaved changes. New promises use the saved setup; existing promises keep their stored inputs." : `Saved ${new Date(initial.updatedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.`}</span>
        <Btn kind="secondary" disabled={!dirty || busy} onClick={() => { setS({ input: initial.input, meta: initial.meta }); setErr(null); }}><RotateCcw className="h-4 w-4" aria-hidden />Undo changes</Btn>
        <Btn disabled={!dirty || busy || errors.length > 0} onClick={save}><Save className="h-4 w-4" aria-hidden />{busy ? "Saving…" : "Save setup"}</Btn>
      </div>
    </div>
  );
}

function InputRow({ f, value, meta, onChange, onMeta }: { f: Field; value: unknown; meta: Meta; onChange: (v: unknown) => void; onMeta: (p: Partial<Meta>) => void }) {
  const bad = invalid(f, value);
  return (
    <div className="grid gap-3 px-5 py-3.5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.6fr)] md:items-center">
      <div className="min-w-0">
        <div className="text-sm font-medium text-ink">{f.label.replace(/^.*?: /, (m) => m)}</div>
        <div className="text-xs text-muted">{f.unit}</div>
      </div>
      <div><Editor f={f} value={value} onChange={onChange} bad={bad} /></div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <select aria-label={`Data class for ${f.label}`} value={meta.cls} onChange={(e) => onMeta({ cls: e.target.value as DataClass })}
          className={`h-8 rounded-md border px-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-accent/15 ${meta.cls === "ASSUMED" ? "border-warn/30 bg-warn-50 text-warn" : meta.cls === "REPORTED" ? "border-ok/30 bg-ok-50 text-ok" : meta.cls === "OBSERVED" ? "border-info/30 bg-info-50 text-info" : "border-accent/30 bg-accent-50 text-accent"}`}>
          {CLASSES.map((c) => <option key={c} value={c}>{CLS_LABEL[c]}</option>)}
        </select>
        <select aria-label={`Confidence for ${f.label}`} value={meta.confidence} onChange={(e) => onMeta({ confidence: e.target.value as Meta["confidence"] })}
          className="h-8 rounded-md border border-line bg-white px-1.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/15">
          {["High", "Medium", "Low"].map((c) => <option key={c} value={c}>{c} confidence</option>)}
        </select>
        <input aria-label={`Source for ${f.label}`} value={meta.source} onChange={(e) => onMeta({ source: e.target.value })} placeholder="Source or reason"
          className="h-8 min-w-0 flex-1 basis-44 rounded-md border border-line bg-white px-2 text-xs text-ink placeholder:text-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
      </div>
    </div>
  );
}

function Editor({ f, value, onChange, bad }: { f: Field; value: unknown; onChange: (v: unknown) => void; bad: boolean }) {
  const share = f.kind === "share" || f.unit === "share";
  const step = share ? 0.01 : f.kind === "int" ? 1 : 0.5;
  if (f.kind === "tri") {
    const t = value as Tri;
    return (
      <div className="flex gap-1.5">
        {(["min", "likely", "max"] as const).map((k) => (
          <label key={k} className="text-[11px] text-subtle">{k === "likely" ? "usual" : k}<NumInput ariaLabel={`${f.label} ${k}`} invalid={bad} value={t[k]} step={step} min={0} onChange={(v) => onChange({ ...t, [k]: v })} className="mt-0.5 w-[72px]" /></label>
        ))}
      </div>
    );
  }
  if (f.kind === "range") {
    const r = value as Range;
    return (
      <div className="flex gap-1.5">
        {(["min", "max"] as const).map((k) => (
          <label key={k} className="text-[11px] text-subtle">{k}<NumInput ariaLabel={`${f.label} ${k}`} invalid={bad} value={r[k]} step={0.01} min={0} max={1} onChange={(v) => onChange({ ...r, [k]: v })} className="mt-0.5 w-[72px]" /></label>
        ))}
      </div>
    );
  }
  if (f.kind === "weekdays") {
    const d = (value as number[]) ?? [];
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label={f.label}>
        {WD.map((w, i) => (
          <button key={w} aria-pressed={d.includes(i)} onClick={() => onChange(d.includes(i) ? d.filter((x) => x !== i) : [...d, i].sort())}
            className={`h-8 min-w-10 rounded-md px-2 text-xs font-medium transition-colors ${d.includes(i) ? "bg-accent text-white" : "border border-line text-muted hover:bg-bg"}`}>{w}</button>
        ))}
      </div>
    );
  }
  return <NumInput ariaLabel={f.label} invalid={bad} value={value as number} step={step} min={0} max={share ? 1 : undefined} onChange={(v) => onChange(f.kind === "int" ? Math.max(0, Math.round(v)) : v)} className="w-28" />;
}
