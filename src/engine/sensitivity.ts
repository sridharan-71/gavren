import { clone } from "./scenario";
import { runCore, analyse } from "./simulate";
import type { ActualState, EngineInput } from "./types";

export interface SensRow { label: string; low: number; high: number; base: number; qLow: number; qHigh: number; qBase: number }

/** Tornado list: move one input to a lower and a higher value, re-run with the same draws (N = 500). */
export function sensitivity(base: EngineInput, state?: ActualState): SensRow[] {
  const quick = (i: EngineInput) => { const o = analyse(i, runCore({ ...i, n: 500 }, { state })); return { p: o.pOnTime, q: o.qSafe }; };
  const b = quick(base);
  const rows: SensRow[] = [];
  const add = (label: string, f: (i: EngineInput, s: number) => void) => {
    const lo = clone(base); f(lo, 0.9); const hi = clone(base); f(hi, 1.1);
    const l = quick(lo), h = quick(hi);
    rows.push({ label, low: l.p, high: h.p, base: b.p, qLow: l.q, qHigh: h.q, qBase: b.q });
  };
  base.hubs.forEach((hub, h) => {
    add(`${hub.name} attendance (-/+10%)`, (i, s) => (i.hubs[h].attendance = Math.min(1, i.hubs[h].attendance * s)));
    hub.stages.forEach((st, k) => {
      add(`${hub.name} ${st.name} rate (-/+10%)`, (i, s) => { const r = i.hubs[h].stages[k].rate; i.hubs[h].stages[k].rate = { min: r.min * s, likely: r.likely * s, max: r.max * s }; });
    });
  });
  return rows.sort((a, b2) => (b2.qHigh - b2.qLow) - (a.qHigh - a.qLow) || Math.abs(b2.high - b2.low) - Math.abs(a.high - a.low));
}
