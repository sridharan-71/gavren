"use client";
// Hand-written SVG charts (no chart library). Data is passed in unchanged from the engine.
import { useMemo, useRef, useState } from "react";
import { fmt } from "@/engine/calendar";
import { n as fmtN } from "@/lib/display";

const C = { accent: "#4f46e5", ink: "#1b2230", muted: "#5f6877", grid: "#eef0f3", line: "#e5e7eb", ok: "#2f7d55", warn: "#b26b00", bad: "#b4372f", today: "#5b4bb7" };

function useHover() {
  const ref = useRef<SVGSVGElement>(null);
  const [x, setX] = useState<number | null>(null);
  const onMove = (e: React.PointerEvent<SVGSVGElement>, width: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setX(((e.clientX - r.left) / r.width) * width);
  };
  return { ref, x, onMove, clear: () => setX(null) };
}

/** Distribution of kits ready by the deadline across runs. */
export function Histogram({ values, qSafe, qty, width = 600, height = 230 }: { values: ArrayLike<number>; qSafe: number; qty: number; width?: number; height?: number }) {
  const { bins, lo, hi, bw, max, n } = useMemo(() => {
    const arr = Array.from(values);
    const lo = Math.floor((Math.min(...arr, qSafe) - 20) / 10) * 10, hi = Math.ceil((Math.max(...arr, qty) + 20) / 10) * 10;
    const nb = 34, bw = (hi - lo) / nb;
    const bins = new Array(nb).fill(0);
    for (const v of arr) bins[Math.min(nb - 1, Math.max(0, Math.floor((v - lo) / bw)))]++;
    return { bins, lo, hi, bw, max: Math.max(...bins), n: arr.length };
  }, [values, qSafe, qty]);
  const pad = { l: 44, r: 12, t: 26, b: 34 };
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  const x = (v: number) => pad.l + ((v - lo) / (hi - lo)) * W;
  const y = (c: number) => pad.t + H - (c / max) * H;
  const hv = useHover();
  const hb = hv.x === null ? null : Math.floor(((hv.x - pad.l) / W) * bins.length);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(lo + f * (hi - lo)));
  const yt = [0, 0.5, 1].map((f) => Math.round(max * f));
  return (
    <div className="relative">
      <svg ref={hv.ref} viewBox={`0 0 ${width} ${height}`} className="w-full touch-none select-none" role="img"
        aria-label={`Histogram of kits ready by the deadline across ${n} simulated runs. Safe quantity ${qSafe}, asked ${qty}.`}
        onPointerMove={(e) => hv.onMove(e, width)} onPointerLeave={hv.clear}>
        {yt.map((v) => <g key={v}><line x1={pad.l} x2={pad.l + W} y1={y(v)} y2={y(v)} stroke={C.grid} /><text x={pad.l - 8} y={y(v) + 4} fontSize={11} fill={C.muted} textAnchor="end">{v}</text></g>)}
        {bins.map((c, i) => {
          const v0 = lo + i * bw;
          const full = v0 + bw / 2 >= qty;
          const active = hb === i;
          return <rect key={i} x={x(v0) + 1} y={y(c)} width={Math.max(1, W / bins.length - 2)} height={pad.t + H - y(c)} rx={2}
            fill={full ? C.ok : C.accent} opacity={hb === null || active ? 0.9 : 0.45} />;
        })}
        <line x1={x(qSafe)} x2={x(qSafe)} y1={pad.t - 8} y2={pad.t + H} stroke={C.warn} strokeWidth={2} />
        <text x={qSafe <= qty ? x(qSafe) - 6 : x(qSafe) + 6} y={pad.t - 12} textAnchor={qSafe <= qty ? "end" : "start"} fontSize={11} fontWeight={600} fill={C.warn}>Safe {fmtN(qSafe)}</text>
        <line x1={x(qty)} x2={x(qty)} y1={pad.t - 8} y2={pad.t + H} stroke={C.ink} strokeDasharray="4 3" strokeWidth={1.25} />
        {(() => { const left = qSafe > qty || x(qty) > width - 100; return <text x={left ? x(qty) - 6 : x(qty) + 6} y={pad.t - 12} textAnchor={left ? "end" : "start"} fontSize={11} fill={C.ink}>Asked {fmtN(qty)}</text>; })()}
        <line x1={pad.l} x2={pad.l + W} y1={pad.t + H} y2={pad.t + H} stroke={C.line} />
        {ticks.map((t) => <text key={t} x={x(t)} y={height - 14} fontSize={11} fill={C.muted} textAnchor="middle">{fmtN(t)}</text>)}
        <text x={pad.l + W / 2} y={height - 1} fontSize={10.5} fill={C.muted} textAnchor="middle">Kits ready by the deadline (per simulated run)</text>
        <text x={12} y={pad.t + H / 2} fontSize={10.5} fill={C.muted} textAnchor="middle" transform={`rotate(-90 12 ${pad.t + H / 2})`}>Runs</text>
      </svg>
      {hb !== null && hb >= 0 && hb < bins.length && (
        <div className="pointer-events-none absolute top-1 rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-[var(--shadow-pop)]"
          style={{ left: `${Math.min(80, Math.max(2, ((x(lo + hb * bw) / width) * 100)))}%` }}>
          <div className="num font-semibold">{fmtN(lo + hb * bw)}–{fmtN(lo + (hb + 1) * bw)} kits</div>
          <div className="num text-gray-300">{bins[hb]} runs ({((bins[hb] / n) * 100).toFixed(1)}%)</div>
        </div>
      )}
    </div>
  );
}

/** Cumulative kits over time: bands across runs, median, average plan. */
export function Fan({ curves, days, deadlineIndex, qty, todayIndex = 0, width = 600, height = 250 }: {
  curves: { p10: number[]; p20: number[]; p50: number[]; p80: number[]; p90: number[]; det: number[] };
  days: string[]; deadlineIndex: number; qty: number; todayIndex?: number; width?: number; height?: number;
}) {
  let end = curves.p10.findIndex((v) => v >= qty);
  end = Math.min(days.length - 1, Math.max(deadlineIndex + 6, (end < 0 ? days.length - 1 : end) + 3));
  const pad = { l: 48, r: 14, t: 14, b: 34 };
  const W = width - pad.l - pad.r, H = height - pad.t - pad.b;
  const ymax = qty * 1.1;
  const x = (t: number) => pad.l + (t / end) * W;
  const y = (v: number) => pad.t + H - (Math.min(v, ymax) / ymax) * H;
  const line = (a: number[]) => a.slice(0, end + 1).map((v, t) => `${t ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const band = (lo: number[], hi: number[]) => line(hi) + lo.slice(0, end + 1).map((v, t) => [t, v] as const).reverse().map(([t, v]) => `L${x(t).toFixed(1)},${y(v).toFixed(1)}`).join("") + "Z";
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * end));
  const hv = useHover();
  const ht = hv.x === null ? null : Math.max(0, Math.min(end, Math.round(((hv.x - pad.l) / W) * end)));
  return (
    <div className="relative">
      <svg ref={hv.ref} viewBox={`0 0 ${width} ${height}`} className="w-full touch-none select-none" role="img"
        aria-label={`Cumulative kits over time across simulated runs. Deadline ${fmt(days[deadlineIndex])}.`}
        onPointerMove={(e) => hv.onMove(e, width)} onPointerLeave={hv.clear}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <g key={f}><line x1={pad.l} x2={pad.l + W} y1={y(qty * f)} y2={y(qty * f)} stroke={C.grid} /><text x={pad.l - 8} y={y(qty * f) + 4} fontSize={11} fill={C.muted} textAnchor="end">{fmtN(qty * f)}</text></g>)}
        <path d={band(curves.p10, curves.p90)} fill={C.accent} opacity={0.1} />
        <path d={band(curves.p20, curves.p80)} fill={C.accent} opacity={0.18} />
        <path d={line(curves.p50)} stroke={C.accent} strokeWidth={2.25} fill="none" />
        {curves.det.length > 0 && <path d={line(curves.det)} stroke={C.warn} strokeWidth={1.5} strokeDasharray="5 4" fill="none" />}
        <line x1={pad.l} x2={pad.l + W} y1={y(qty)} y2={y(qty)} stroke={C.ink} strokeDasharray="2 3" opacity={0.6} />
        <line x1={x(deadlineIndex)} x2={x(deadlineIndex)} y1={pad.t} y2={pad.t + H} stroke={C.bad} strokeWidth={1.5} />
        <text x={x(deadlineIndex) - 5} y={pad.t + 12} fontSize={11} fill={C.bad} textAnchor="end" fontWeight={600}>Deadline</text>
        {todayIndex > 0 && <><line x1={x(todayIndex)} x2={x(todayIndex)} y1={pad.t} y2={pad.t + H} stroke={C.today} strokeDasharray="3 3" /><text x={x(todayIndex) + 5} y={pad.t + 12} fontSize={11} fill={C.today} fontWeight={600}>Today</text></>}
        <line x1={pad.l} x2={pad.l + W} y1={pad.t + H} y2={pad.t + H} stroke={C.line} />
        {ticks.map((t) => <text key={t} x={x(t)} y={height - 14} fontSize={11} fill={C.muted} textAnchor="middle">{fmt(days[t])}</text>)}
        <text x={14} y={pad.t + H / 2} fontSize={10.5} fill={C.muted} textAnchor="middle" transform={`rotate(-90 14 ${pad.t + H / 2})`}>Kits packed</text>
        {ht !== null && <><line x1={x(ht)} x2={x(ht)} y1={pad.t} y2={pad.t + H} stroke={C.ink} opacity={0.25} /><circle cx={x(ht)} cy={y(curves.p50[ht])} r={4} fill={C.accent} stroke="#fff" strokeWidth={1.5} /></>}
      </svg>
      {ht !== null && (
        <div className="pointer-events-none absolute top-2 rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-[var(--shadow-pop)]"
          style={{ left: `${Math.min(70, Math.max(9, (x(ht) / width) * 100 + 2))}%` }}>
          <div className="font-semibold">{fmt(days[ht])}</div>
          <div className="num text-gray-300">Median run: {fmtN(curves.p50[ht])} kits</div>
          <div className="num text-gray-300">Middle 60%: {fmtN(curves.p20[ht])}–{fmtN(curves.p80[ht])}</div>
          {curves.det.length > 0 && <div className="num text-amber-300">Average plan: {fmtN(curves.det[ht])}</div>}
        </div>
      )}
    </div>
  );
}

export function FanLegend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-accent/30" />Middle 60% of runs</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-accent/10" />Middle 80%</span>
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-accent" />Median run</span>
      <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-warn" />Average-based plan</span>
    </div>
  );
}

export function HistLegend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent" />Short of the order</span>
      <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ok" />Full order met</span>
      <span className="flex items-center gap-1.5"><span className="h-3 w-0.5 bg-warn" />Safe quantity (80% of runs reach it)</span>
    </div>
  );
}

/** Horizontal share bars (bottleneck). */
export function Bars({ shares, labels, sub }: { shares: Record<string, number>; labels?: Record<string, string>; sub?: Record<string, string> }) {
  const rows = Object.entries(shares).filter(([, v]) => v > 0.004).sort((a, b) => b[1] - a[1]);
  if (!rows.length) return <div className="text-sm text-muted">No hub finished the order within the simulated horizon.</div>;
  return (
    <div className="space-y-4">
      {rows.map(([k, v], i) => (
        <div key={k}>
          <div className="mb-1.5 flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <span className="text-sm font-medium text-ink">{labels?.[k] ?? k}</span>
              {sub?.[k] && <span className="ml-2 text-xs text-muted">{sub[k]}</span>}
            </div>
            <span className="num text-sm font-semibold text-ink">{Math.round(v * 100)}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line-soft">
            <div className={`h-2 rounded-full ${i === 0 ? "bg-bad" : "bg-gray-400"}`} style={{ width: `${Math.max(1.5, v * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}
