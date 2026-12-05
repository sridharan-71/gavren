// Small, dependency-free visuals shared by staff and buyer pages. No hooks: usable in server components.
import type { ReactNode } from "react";

const pct5 = (p: number) => (p < 0.05 ? "under 5%" : p > 0.95 ? "over 95%" : `${Math.round(p * 20) * 5}%`);
export const chanceWords = pct5;

/** How a chance compares with the enterprise's promise level. */
export function chanceTone(p: number, threshold: number): "ok" | "warn" | "bad" {
  if (p >= threshold) return "ok";
  if (p >= threshold - 0.25) return "warn";
  return "bad";
}
const TONE = {
  ok: { text: "text-ok", bar: "bg-ok", soft: "bg-ok-50", label: "On track" },
  warn: { text: "text-warn", bar: "bg-warn", soft: "bg-warn-50", label: "Needs watching" },
  bad: { text: "text-bad", bar: "bg-bad", soft: "bg-bad-50", label: "At risk" },
} as const;
export const toneLabel = (t: keyof typeof TONE) => TONE[t].label;

/**
 * The promise meter: one track from 0 to 100%. A tick marks the enterprise's promise level, a hollow marker the
 * previous forecast and a solid marker the current one, so a change is visible without reading numbers.
 */
export function PromiseMeter({ p, previous, threshold, size = "lg", tone: toneIn }: { p: number; previous?: number | null; threshold?: number; size?: "lg" | "sm"; tone?: "ok" | "warn" | "bad" }) {
  const tone = toneIn ?? (threshold === undefined ? "ok" : chanceTone(p, threshold));
  const pos = (x: number) => `${Math.min(98.5, Math.max(1.5, x * 100))}%`;
  const moved = previous !== undefined && previous !== null && Math.abs(previous - p) >= 0.05;
  const h = size === "lg" ? "h-3" : "h-2";
  return (
    <div className="w-full" role="img" aria-label={`Chance of delivering on time: ${pct5(p)}${moved ? `, was ${pct5(previous!)}` : ""}${threshold !== undefined ? `. Promise level ${Math.round(threshold * 100)}%` : ""}`}>
      <div className={`relative ${h} rounded-full bg-line-soft`}>
        <div className={`absolute inset-y-0 left-0 rounded-full ${TONE[tone].bar}`} style={{ width: pos(p) }} />
        {moved && (
          <>
            <div className="absolute top-1/2 h-[3px] -translate-y-1/2 bg-ink/25" style={{ left: pos(Math.min(p, previous!)), width: `calc(${pos(Math.max(p, previous!))} - ${pos(Math.min(p, previous!))})` }} />
            <div className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink/40 bg-card" style={{ left: pos(previous!) }} title={`Earlier forecast: ${pct5(previous!)}`} />
          </>
        )}
        <div className={`absolute top-1/2 ${size === "lg" ? "h-5 w-5" : "h-3.5 w-3.5"} -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card ${TONE[tone].bar} shadow`} style={{ left: pos(p) }} />
        {threshold !== undefined && (
          <div className="absolute -top-1.5 -bottom-1.5 w-0.5 -translate-x-1/2 bg-ink" style={{ left: pos(threshold) }} />
        )}
      </div>
      {size === "lg" && (
        <div className="relative mt-2 h-4 text-[11px] text-muted">
          <span className="absolute left-0 hidden sm:inline">0%</span>
          {threshold !== undefined && <span className="absolute -translate-x-1/2 whitespace-nowrap font-medium text-ink" style={{ left: pos(threshold) }}>Our promise level {Math.round(threshold * 100)}%</span>}
          <span className="absolute right-0 hidden sm:inline">100%</span>
        </div>
      )}
    </div>
  );
}

/** Big chance number with its status word and change. */
export function ChanceHeadline({ p, previous, threshold }: { p: number; previous?: number | null; threshold: number }) {
  const tone = chanceTone(p, threshold);
  const diff = previous === undefined || previous === null ? 0 : p - previous;
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
      <div className={`num text-[44px] font-semibold leading-none tracking-tight ${TONE[tone].text}`}>{pct5(p)}</div>
      <div className="pb-1">
        <div className={`inline-flex items-center rounded-md px-2 py-0.5 text-[13px] font-semibold ${TONE[tone].soft} ${TONE[tone].text}`}>{TONE[tone].label}</div>
        {Math.abs(diff) >= 0.05 && (
          <div className="mt-1 text-[13px] text-muted">{diff < 0 ? "Down" : "Up"} from {pct5(previous!)}</div>
        )}
      </div>
    </div>
  );
}

/**
 * Forecast history: chance of on-time delivery at each forecast, oldest to newest, with the promise level as a
 * dashed line. Steps (not a smooth curve): the chance only changes when a new forecast is made.
 * Lines are drawn in a stretched SVG; labels are HTML so text stays the same size on phones and desktops.
 */
export function ForecastHistory({ points, threshold }: { points: { at: string; p: number; label: string }[]; threshold: number }) {
  if (points.length < 2) return null;
  const X = (i: number) => 4 + (i * 92) / (points.length - 1); // percent, leaving room for end labels
  const Y = (p: number) => (1 - p) * 100;
  const d = points.map((pt, i) => (i === 0 ? `M${X(i)},${Y(pt.p)}` : `H${X(i)}V${Y(pt.p)}`)).join("");
  const color = (p: number) => { const t = chanceTone(p, threshold); return t === "ok" ? "bg-ok" : t === "warn" ? "bg-warn" : "bg-bad"; };
  return (
    <figure aria-label={`Forecast history: ${points.map((pt) => `${pt.label} ${pct5(pt.p)}`).join(", ")}`}>
      <div className="flex gap-3">
        <div className="relative w-9 shrink-0 text-right text-[12px] text-muted" aria-hidden>
          {[1, 0.5, 0].map((g) => <span key={g} className="absolute right-0 -translate-y-1/2" style={{ top: `${Y(g)}%` }}>{g * 100}%</span>)}
        </div>
        <div className="relative h-44 flex-1">
          {[1, 0.5, 0].map((g) => <div key={g} className="absolute inset-x-0 border-t border-line" style={{ top: `${Y(g)}%` }} aria-hidden />)}
          <div className="absolute inset-x-0 border-t-2 border-dashed border-ink/70" style={{ top: `${Y(threshold)}%` }} aria-hidden />
          <span className="absolute right-0 -translate-y-full pb-0.5 text-[12px] font-medium text-ink" style={{ top: `${Y(threshold)}%` }}>Promise level {Math.round(threshold * 100)}%</span>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
          </svg>
          {points.map((pt, i) => (
            <div key={i} className="absolute" style={{ left: `${X(i)}%`, top: `${Y(pt.p)}%` }}>
              <span className={`absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card ${color(pt.p)}`} aria-hidden />
              <span className={`absolute whitespace-nowrap text-[14px] font-semibold text-ink ${pt.p > 0.85 ? "top-2" : "bottom-2"} ${i === points.length - 1 ? "right-2" : "left-2"}`}>{pct5(pt.p)}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="relative ml-12 mt-2 h-5 text-[12px] text-muted">
        {points.map((pt, i) => (
          <span key={i} className={`absolute whitespace-nowrap ${i === 0 ? "" : i === points.length - 1 ? "-translate-x-full" : "-translate-x-1/2"}`} style={{ left: `${X(i)}%` }}>{pt.label}</span>
        ))}
      </div>
    </figure>
  );
}

/** A labelled horizontal bar: value of total, optional second segment (e.g. rejected) and an optional plan marker. */
export function QtyBar({ label, sub, value, total, second, secondLabel, plan, planLabel, tone = "accent", color }: {
  label: ReactNode; sub?: ReactNode; value: number; total: number; second?: number; secondLabel?: string; plan?: number; planLabel?: string; tone?: "accent" | "ok"; color?: string;
}) {
  const w = (v: number) => `${Math.min(100, Math.max(0, (v / Math.max(1, total)) * 100))}%`;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <div className="min-w-0 text-sm font-medium text-ink">{label}{sub && <span className="ml-1.5 font-normal text-muted">{sub}</span>}</div>
        <div className="num text-sm text-ink"><b>{value.toLocaleString("en-IN")}</b> <span className="text-muted">of {total.toLocaleString("en-IN")}</span></div>
      </div>
      <div className="relative mt-1.5 flex h-3 overflow-hidden rounded-full bg-line-soft">
        <div className={color ? "" : tone === "ok" ? "bg-ok" : "bg-accent"} style={{ width: w(value), background: color }} />
        {second !== undefined && second > 0 && <div className="bg-[#9aa3b2]" style={{ width: w(second) }} title={secondLabel} />}
        {plan !== undefined && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: w(plan) }} title={planLabel} />}
      </div>
      {(second !== undefined && second > 0) || plan !== undefined ? (
        <div className="mt-1 flex flex-wrap gap-x-4 text-[12px] text-muted">
          {second !== undefined && second > 0 && <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-[#9aa3b2]" aria-hidden />{second.toLocaleString("en-IN")} {secondLabel ?? "rejected"}</span>}
          {plan !== undefined && <span><span className="mr-1 inline-block h-2.5 w-0.5 bg-ink align-middle" aria-hidden />{planLabel}</span>}
        </div>
      ) : null}
    </div>
  );
}

/** The order's journey. Current step is filled; later steps are outlined. */
export function Journey({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex w-full items-start" aria-label="Order progress">
      {steps.map((s, i) => {
        const done = i < current, on = i === current;
        return (
          <li key={s} className="relative flex min-w-0 flex-1 flex-col items-center text-center" aria-current={on ? "step" : undefined}>
            {i > 0 && <span className={`absolute right-1/2 top-[11px] h-0.5 w-full ${i <= current ? "bg-accent" : "bg-line"}`} aria-hidden />}
            <span className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${done ? "bg-accent text-white" : on ? "bg-accent text-white ring-4 ring-accent-50" : "border-2 border-line bg-card text-muted"}`}>
              {done ? "✓" : i + 1}
            </span>
            <span className={`mt-1.5 px-1 text-[12px] leading-tight ${on ? "font-semibold text-ink" : done ? "text-ink" : "text-muted"}`}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- dashboard charts (reference-style: KPI cards, grouped bars, donut, target bars) ----------

export const HUB_COLOR: Record<string, string> = { A: "var(--color-hub-a)", B: "var(--color-hub-b)", C: "var(--color-hub-c)" };
export const HUB_SOFT: Record<string, string> = { A: "var(--color-hub-a-50)", B: "var(--color-hub-b-50)", C: "var(--color-hub-c-50)" };

/** Tiny area chart for a KPI card. Needs 2+ real points; otherwise nothing is drawn. */
export function Sparkline({ values, color = "var(--color-accent)" }: { values: number[]; color?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const pt = (v: number, i: number) => `${(i / (values.length - 1)) * 100},${36 - ((v - min) / (max - min || 1)) * 32}`;
  const line = values.map((v, i) => pt(v, i)).join(" ");
  const id = `sp${values.join("_").slice(0, 24)}${color.length}`;
  return (
    <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-12 w-28" aria-hidden>
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.25" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <polygon points={`0,40 ${line} 100,40`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export function KpiCard({ icon, tint, label, value, sub, trend, spark, sparkColor }: {
  icon: ReactNode; tint: string; label: string; value: ReactNode; sub?: ReactNode;
  trend?: { text: string; good: boolean } | null; spark?: number[]; sparkColor?: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: tint }}>{icon}</span>
        {trend && <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${trend.good ? "bg-ok-50 text-ok" : "bg-bad-50 text-bad"}`}>{trend.text}</span>}
      </div>
      <div className="mt-4 text-[13px] text-muted">{label}</div>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="num mt-1 text-[28px] font-semibold leading-tight tracking-tight text-ink">{value}</div>
          {sub && <div className="mt-0.5 text-[12px] text-muted">{sub}</div>}
        </div>
        {spark && <Sparkline values={spark} color={sparkColor} />}
      </div>
    </div>
  );
}

/** Grouped vertical bars per day with a hover/focus tooltip. Each series keeps one colour. */
export function GroupedBars({ days, series }: { days: { label: string; values: Record<string, number> }[]; series: { key: string; label: string; color: string }[] }) {
  const max = Math.max(1, ...days.flatMap((d) => series.map((s) => d.values[s.key] ?? 0)));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const ticks = [top, top / 2, 0];
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5 text-[13px] text-muted"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />{s.label}</span>)}
      </div>
      <div className="mt-4 flex gap-3">
        <div className="relative w-8 shrink-0 text-right text-[11px] text-subtle" aria-hidden>
          {ticks.map((t, i) => <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }}>{t.toLocaleString("en-IN")}</span>)}
        </div>
        <div className="relative h-52 flex-1">
          {ticks.map((t, i) => <div key={t} className="absolute inset-x-0 border-t border-dashed border-line" style={{ top: `${(i / (ticks.length - 1)) * 100}%` }} aria-hidden />)}
          <div className="absolute inset-0 flex items-end justify-around gap-1">
            {days.map((d) => (
              <div key={d.label} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center gap-[3px] rounded-md outline-none hover:bg-line-soft/60 focus:bg-line-soft/60"
                aria-label={`${d.label}: ${series.map((s) => `${s.label} ${d.values[s.key] ?? 0}`).join(", ")}`}>
                {series.map((s) => (
                  <div key={s.key} className="w-full max-w-[14px] rounded-t-[4px]" style={{ height: `${((d.values[s.key] ?? 0) / top) * 100}%`, background: s.color }} />
                ))}
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max -translate-x-1/2 rounded-lg border border-line bg-card px-3 py-2 text-[12px] shadow-[var(--shadow-pop)] group-hover:block group-focus:block">
                  <div className="mb-1 font-semibold text-ink">{d.label}</div>
                  {series.map((s) => <div key={s.key} className="flex items-center gap-1.5 text-muted"><span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />{s.label}: <b className="num text-ink">{(d.values[s.key] ?? 0).toLocaleString("en-IN")}</b></div>)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="ml-11 mt-2 flex justify-around text-[11px] text-subtle">{days.map((d) => <span key={d.label} className="flex-1 text-center">{d.label}</span>)}</div>
    </div>
  );
}

/** Donut with a centre total and a legend. */
export function Donut({ segments, centerLabel }: { segments: { label: string; value: number; color: string }[]; centerLabel: string }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const R = 15.915; // circumference 100
  let offset = 25;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 42 42" className="h-full w-full -rotate-0" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(", ")}>
          <circle cx="21" cy="21" r={R} fill="none" stroke="var(--color-line-soft)" strokeWidth="5" />
          {total > 0 && segments.map((s) => {
            const len = (s.value / total) * 100;
            const el = <circle key={s.label} cx="21" cy="21" r={R} fill="none" stroke={s.color} strokeWidth="5" strokeDasharray={`${len} ${100 - len}`} strokeDashoffset={offset} />;
            offset -= len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="num text-2xl font-semibold text-ink">{total}</div>
          <div className="text-[11px] text-muted">{centerLabel}</div>
        </div>
      </div>
      <ul className="w-full space-y-2">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center justify-between text-[13px]">
            <span className="inline-flex items-center gap-2 text-ink"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}</span>
            <span className="num text-muted"><b className="text-ink">{s.value}</b>{total ? ` (${Math.round((s.value / total) * 100)}%)` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Budget performance" style rows: coloured bar of value against a target. */
export function TargetBars({ rows }: { rows: { label: string; sub?: string; value: number; target: number; color: string }[] }) {
  return (
    <ul className="space-y-5">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-[14px]">
            <span className="min-w-0 truncate font-medium text-ink">{r.label}{r.sub && <span className="ml-1.5 font-normal text-muted">{r.sub}</span>}</span>
            <span className="num shrink-0 text-muted"><b className="text-ink">{r.value.toLocaleString("en-IN")}</b> / {r.target.toLocaleString("en-IN")}</span>
          </div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line-soft">
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, (r.value / Math.max(1, r.target)) * 100)}%`, background: r.color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
