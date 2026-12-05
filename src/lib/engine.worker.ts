// Runs the engine off the main thread so sliders and the fix ladder never freeze the page.
import { simulate } from "@/engine/simulate";
import { combine, standardLevers } from "@/engine/levers";
import { sensitivity } from "@/engine/sensitivity";
import type { ActualState, EngineInput } from "@/engine/types";

export type Req =
  | { id: number; type: "simulate"; input: EngineInput; state?: ActualState }
  | { id: number; type: "ladder"; input: EngineInput; state?: ActualState; todayIso?: string; exclude: string[] }
  | { id: number; type: "sensitivity"; input: EngineInput; state?: ActualState };

export interface LadderRow { id: string; label: string; pOnTime: number; p80: string | null; qSafe: number; combo: boolean }

self.onmessage = (e: MessageEvent<Req>) => {
  const m = e.data;
  try {
    if (m.type === "simulate") {
      (self as unknown as Worker).postMessage({ id: m.id, result: simulate(m.input, m.state) });
    } else if (m.type === "ladder") {
      // Every lever re-uses the same random draws (counter-based RNG = Common Random Numbers).
      const quick = (i: EngineInput) => simulate({ ...i, n: Math.min(i.n, 1000) }, m.state);
      const levers = standardLevers(m.input, m.todayIso, m.state?.todayIndex ?? 0).filter((l) => !m.exclude.includes(l.id));
      const rows: LadderRow[] = levers.map((l) => {
        const o = quick(l.apply(m.input));
        return { id: l.id, label: l.label, pOnTime: o.pOnTime, p80: o.p80, qSafe: o.qSafe, combo: false };
      });
      // combinations: best two people levers, then plus Sundays
      const people = rows.filter((r) => !r.id.startsWith("sun") && !r.id.startsWith("exp") && !r.id.startsWith("train")).sort((a, b) => b.pOnTime - a.pOnTime || b.qSafe - a.qSafe);
      const byId = Object.fromEntries(levers.map((l) => [l.id, l]));
      const combos: string[][] = [];
      if (people.length >= 2) combos.push([people[0].id, people[1].id]);
      if (people.length >= 2 && byId["sun2"]) combos.push([people[0].id, people[1].id, "sun2"]);
      if (people.length >= 2 && byId["sunall"]) combos.push([people[0].id, people[1].id, "sunall"]);
      for (const ids of combos) {
        const c = combine(ids.map((i) => byId[i]));
        const o = quick(c.apply(m.input));
        rows.push({ id: c.id, label: c.label, pOnTime: o.pOnTime, p80: o.p80, qSafe: o.qSafe, combo: true });
      }
      (self as unknown as Worker).postMessage({ id: m.id, result: rows.sort((a, b) => b.pOnTime - a.pOnTime || b.qSafe - a.qSafe) });
    } else if (m.type === "sensitivity") {
      (self as unknown as Worker).postMessage({ id: m.id, result: sensitivity(m.input, m.state) });
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: m.id, error: String(err) });
  }
};
