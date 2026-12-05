import { describe, expect, test } from "vitest";
import { analyse, runCore, simulate, qSafe } from "./simulate";
import { demoInput, clone } from "./scenario";
import { fromLogs, generateDemoLog } from "./repromise";
import type { EngineInput } from "./types";

const Q = 1500;
const small = (n: number, seed = 20260120): EngineInput => ({ ...clone(demoInput), n, seed });
const p = (i: EngineInput) => analyse(i, runCore(i)).pOnTime;

describe("Promise Engine (test plan, doc section 12)", () => {
  test("1 reproducibility: same seed gives identical results", () => {
    const a = runCore(small(300)), b = runCore(small(300));
    expect(Array.from(a.C)).toEqual(Array.from(b.C));
  });

  test("2 zero uncertainty: 5 artisans x 10/day -> 500 units in exactly 10 working days", () => {
    const z: EngineInput = { ...small(50), qty: 500, hubs: [{ name: "Z", component: "z", attendance: 1, rateUncertainty: 0,
      stages: [{ name: "Make", unit: "u", artisans: 5, trainees: 0, rate: { min: 10, likely: 10, max: 10 }, reject: { min: 0, max: 0 }, traineeStart: 1, rampDays: 1 }],
      material: { name: "m", stock: 1e6, yield: { min: 1, max: 1 }, deliveryQty: 0, leadDays: { min: 0, likely: 0, max: 0 } } }],
      packRate: { min: 1e4, likely: 1e4, max: 1e4 } };
    const r = runCore(z);
    for (let k = 0; k < r.n; k++) {
      const first = Array.from(r.C.subarray(k * r.T, (k + 1) * r.T)).findIndex((c) => c >= 500);
      expect(first).toBe(9); // 0-based index 9 = 10th working day
    }
  });

  test("3a monotonicity: adding weavers never lowers on-time probability (CRN)", () => {
    const ps = [0, 1, 2, 3, 4].map((k) => { const i = small(600); i.hubs[1].stages[0].artisans += k; return p(i); });
    for (let k = 1; k < ps.length; k++) expect(ps[k]).toBeGreaterThanOrEqual(ps[k - 1]);
  });

  test("3b monotonicity: higher reject rate never raises Q_safe", () => {
    const qs = [0.1, 0.15, 0.2, 0.25].map((hi) => { const i = small(600); i.hubs[1].stages[0].reject.max = hi; return analyse(i, runCore(i)).qSafe; });
    for (let k = 1; k < qs.length; k++) expect(qs[k]).toBeLessThanOrEqual(qs[k - 1]);
  });

  test("4 Q_safe meets P(K >= q) >= 0.8 and q+1 fails", () => {
    const o = analyse(small(2000), runCore(small(2000)));
    const K = Array.from(o.kitsByDeadline);
    const share = (q: number) => K.filter((k) => k >= q).length / K.length;
    expect(share(o.qSafe)).toBeGreaterThanOrEqual(0.8);
    expect(share(o.qSafe + 1)).toBeLessThan(0.8);
    expect(qSafe([5, 4, 3, 2, 1], 0.8)).toBe(2);
  });

  test("5 convergence: N=1000 vs N=4000 (independent seeds) within 3 combined standard errors", () => {
    const p1 = p(small(1000, 1)), p4 = p(small(4000, 2));
    const se = Math.sqrt((p1 * (1 - p1)) / 1000 + (p4 * (1 - p4)) / 4000);
    expect(Math.abs(p1 - p4)).toBeLessThanOrEqual(3 * se);
  });

  test("6 bottleneck shares sum to 1", () => {
    const o = simulate(small(500));
    expect(Object.values(o.bottleneck).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  test("7 multi-hub: kits never exceed any hub's finished components", () => {
    const r = runCore(small(300));
    for (let h = 0; h < r.H; h++) for (let k = 0; k < r.n * r.T; k++) expect(r.C[k]).toBeLessThanOrEqual(r.G[h * r.n * r.T + k] + 1e-9);
  });

  test("8 re-promise: logged work is counted once and never re-simulated", () => {
    const logs = generateDemoLog(demoInput, 14);
    const { input, state } = fromLogs(demoInput, logs);
    const loggedPacked = logs.reduce((a, l) => a + l.packed, 0);
    expect(state.packed).toBe(loggedPacked);
    const r = runCore({ ...input, n: 200 }, { state });
    for (let k = 0; k < r.n; k++) {
      for (let t = 0; t < 14; t++) expect(r.C[k * r.T + t]).toBe(state.packedHistory![t]); // past days are frozen actuals
      expect(r.C[k * r.T + 13]).toBe(loggedPacked);
      expect(r.C[k * r.T + r.T - 1]).toBeGreaterThanOrEqual(loggedPacked);
    }
    // conservation of actuals: finished units = packed + finished waiting
    state.hubs.forEach((h) => expect(h.made).toBeGreaterThanOrEqual(state.packed));
  });

  test("9 conservation: finished components never exceed usable material", () => {
    const i = small(300); const r = runCore(i);
    i.hubs.forEach((hub, h) => {
      for (let k = 0; k < r.n; k++) expect(r.G[(h * r.n + k) * r.T + r.T - 1]).toBeLessThanOrEqual(hub.material.stock + hub.material.deliveryQty);
    });
  });

  test("matches the Python reference within Monte Carlo error", () => {
    const o = simulate(demoInput);
    expect(Math.abs(o.pOnTime - 0.174)).toBeLessThan(3 * Math.sqrt(0.174 * 0.826 / 2000) * 1.5);
    expect(o.deterministic.kitsByDeadline).toBe(1458);
    expect(o.p50).toBe("2027-01-23");
    expect(o.p80).toBe("2027-01-26");
    expect(Math.abs(o.qSafe - 1350)).toBeLessThan(25);
  });
});
