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
export function QtyBar({ label, sub, value, total, second, secondLabel, plan, planLabel, tone = "accent" }: {
  label: ReactNode; sub?: ReactNode; value: number; total: number; second?: number; secondLabel?: string; plan?: number; planLabel?: string; tone?: "accent" | "ok";
}) {
  const w = (v: number) => `${Math.min(100, Math.max(0, (v / Math.max(1, total)) * 100))}%`;
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <div className="min-w-0 text-sm font-medium text-ink">{label}{sub && <span className="ml-1.5 font-normal text-muted">{sub}</span>}</div>
        <div className="num text-sm text-ink"><b>{value.toLocaleString("en-IN")}</b> <span className="text-muted">of {total.toLocaleString("en-IN")}</span></div>
      </div>
      <div className="relative mt-1.5 flex h-3 overflow-hidden rounded-full bg-line-soft">
        <div className={tone === "ok" ? "bg-ok" : "bg-accent"} style={{ width: w(value) }} />
        {second !== undefined && second > 0 && <div className="bg-bad/70" style={{ width: w(second) }} title={secondLabel} />}
        {plan !== undefined && <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: w(plan) }} title={planLabel} />}
      </div>
      {(second !== undefined && second > 0) || plan !== undefined ? (
        <div className="mt-1 flex flex-wrap gap-x-4 text-[12px] text-muted">
          {second !== undefined && second > 0 && <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-bad/70" aria-hidden />{second.toLocaleString("en-IN")} {secondLabel ?? "rejected"}</span>}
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
