import { indexOnOrBefore, weekday, workingDays } from "./calendar";
import { STREAM, floorQty, prefix, slot, tri, triMean, u } from "./rng";
import type { ActualState, EngineInput, EngineOutput } from "./types";
import { assertValid } from "./validate";

export interface RawRuns {
  n: number;
  T: number;
  H: number;
  days: string[];
  deadlineIndex: number;
  C: Float64Array;   // cumulative kits packed: C[r*T + t]
  G: Float64Array;   // cumulative good finished components: G[(h*n + r)*T + t]
}

/**
 * Core flow model. One run = one possible future.
 *
 * Each working day, for each hub and each stage in order:
 *   capacity  = level x sum over artisans of present x rate x trainee speed
 *   processed = min(capacity, units waiting at this stage)   <- cannot make from nothing
 *   good      = processed x (1 - reject)                      <- moves ONCE to the next buffer
 * Then the packing desk packs min(desk capacity, finished units available at EVERY hub).
 *
 * Runs are uncapped (the cluster works on this order only), so one simulation gives the
 * whole curve C_r(t), from which both T_r(Q) and K_r(D) are read.
 */
export function runCore(input: EngineInput, opts: { deterministic?: boolean; state?: ActualState } = {}): RawRuns {
  const det = !!opts.deterministic;
  const n = det ? 1 : input.n;
  const T = input.horizonDays;
  const H = input.hubs.length;
  const days = workingDays(input.start, T, input.holidays, input.extraWorkdays);
  const wd = days.map(weekday);
  const deadlineIndex = indexOnOrBefore(days, input.deadline);
  const C = new Float64Array(n * T);
  const G = new Float64Array(H * n * T);
  const seed = input.seed;
  const st = opts.state;
  const offset = st ? st.todayIndex : 0;
  const need = input.qty;

  for (let r = 0; r < n; r++) {
    // ---- per-run uncertain values
    const raw = new Float64Array(H), pend = new Float64Array(H), arr = new Float64Array(H), made = new Float64Array(H), level = new Float64Array(H);
    const buf: Float64Array[] = [];
    const rej: Float64Array[] = [];
    for (let h = 0; h < H; h++) {
      const hub = input.hubs[h];
      const m = hub.material;
      const S = hub.stages.length;
      rej.push(new Float64Array(S));
      for (let k = 0; k < S; k++) {
        const rr = hub.stages[k].reject;
        rej[h][k] = det ? (rr.min + rr.max) / 2 : rr.min + (rr.max - rr.min) * u(seed, STREAM.reject, r, h, k);
      }
      level[h] = det ? 1 : 1 + hub.rateUncertainty * (2 * u(seed, STREAM.level, r, h) - 1);
      if (st) {
        const s = st.hubs[h];
        raw[h] = s.raw; pend[h] = s.pending; arr[h] = s.arrivalDay; made[h] = s.made;
        buf.push(Float64Array.from(s.buffers));
      } else {
        const y = det ? (m.yield.min + m.yield.max) / 2 : m.yield.min + (m.yield.max - m.yield.min) * u(seed, STREAM.yield, r, h);
        const lead = det ? triMean(m.leadDays) : tri(u(seed, STREAM.lead, r, h), m.leadDays.min, m.leadDays.likely, m.leadDays.max);
        raw[h] = floorQty(m.stock * y);
        pend[h] = floorQty(m.deliveryQty * y);
        arr[h] = Math.round(lead);
        buf.push(new Float64Array(S + 1));
      }
    }
    let packed = st ? st.packed : 0;

    let t = 0;
    for (; t < T; t++) {
      if (t < offset) { C[r * T + t] = st?.packedHistory?.[t] ?? packed; for (let h = 0; h < H; h++) G[(h * n + r) * T + t] = made[h]; continue; }
      for (let h = 0; h < H; h++) {
        const hub = input.hubs[h];
        const S = hub.stages.length;
        if (pend[h] > 0 && t >= arr[h]) { raw[h] += pend[h]; pend[h] = 0; }
        for (let k = 0; k < S; k++) {
          const stg = hub.stages[k];
          if (stg.batchWeekdays && stg.batchWeekdays.length && !stg.batchWeekdays.includes(wd[t])) continue;
          const slots = stg.artisans + stg.trainees;
          // trainees count from the day they start; before that they are not there
          const since = t - (stg.traineeStartIndex ?? 0);
          const ramp = since < 0 ? 0 : Math.min(1, stg.traineeStart + (1 - stg.traineeStart) * (since / Math.max(1, stg.rampDays)));
          let cap = 0;
          if (det) {
            cap = hub.attendance * triMean(stg.rate) * (stg.artisans + stg.trainees * ramp);
          } else {
            const pa = prefix(seed, STREAM.attend, r, h, k, t);
            const pr = prefix(seed, STREAM.rate, r, h, k, t);
            for (let a = 0; a < slots; a++) {
              if (slot(pa, a) >= hub.attendance) continue;
              const out = tri(slot(pr, a), stg.rate.min, stg.rate.likely, stg.rate.max);
              cap += a < stg.artisans ? out : out * ramp;
            }
            cap *= level[h];
          }
          const src = k === 0 ? raw[h] : buf[h][k];
          const done = Math.min(cap, src);
          if (k === 0) raw[h] -= done; else buf[h][k] -= done;
          const good = done * (1 - rej[h][k]);
          buf[h][k + 1] += good;
          if (k === S - 1) made[h] += good;
        }
        G[(h * n + r) * T + t] = made[h];
      }
      const pcap = det ? triMean(input.packRate) : tri(u(seed, STREAM.pack, r, 0, 0, t), input.packRate.min, input.packRate.likely, input.packRate.max);
      let ready = Infinity;
      for (let h = 0; h < H; h++) ready = Math.min(ready, Math.floor(buf[h][input.hubs[h].stages.length]));
      const kits = Math.max(0, Math.floor(Math.min(pcap, ready)));
      if (kits > 0) {
        for (let h = 0; h < H; h++) buf[h][input.hubs[h].stages.length] -= kits;
        packed += kits;
      }
      C[r * T + t] = packed;
      // early exit: past the deadline, order done and every hub done -> nothing else to learn
      if (t >= deadlineIndex && packed >= need) {
        let all = true;
        for (let h = 0; h < H; h++) if (made[h] < need) all = false;
        if (all) break;
      }
    }
    for (let t2 = t + 1; t2 < T; t2++) {
      C[r * T + t2] = packed;
      for (let h = 0; h < H; h++) G[(h * n + r) * T + t2] = made[h];
    }
  }
  return { n, T, H, days, deadlineIndex, C, G };
}

/** First day index on which a cumulative curve reaches q (Infinity if never). */
function firstReach(arr: Float64Array, base: number, T: number, q: number): number {
  for (let t = 0; t < T; t++) if (arr[base + t] >= q) return t;
  return Infinity;
}

/** Largest whole q with share(K >= q) >= p. Exact order statistic, no interpolation. */
export function qSafe(K: ArrayLike<number>, p: number): number {
  if (!Number.isFinite(p) || p <= 0 || p > 1) throw new Error("Q_safe threshold must be in (0, 1].");
  if (K.length === 0) throw new Error("Q_safe needs at least one run.");
  const s = Array.from(K);
  if (s.some((v) => !Number.isFinite(v) || v < 0)) throw new Error("Q_safe values must be finite and non-negative.");
  s.sort((a, b) => b - a);
  return Math.floor(s[Math.ceil(p * s.length) - 1]);
}

/** Smallest day index reached by at least share p of runs. */
function pctlDay(finish: number[], p: number): number {
  const s = [...finish].sort((a, b) => a - b);
  return s[Math.ceil(p * s.length) - 1];
}

export function analyse(input: EngineInput, raw: RawRuns, detRaw?: RawRuns, startedAt?: number): EngineOutput {
  const { n, T, H, days, deadlineIndex: D, C, G } = raw;
  const Q = input.qty;
  const finish: number[] = new Array(n);
  const K = new Float64Array(n);
  for (let r = 0; r < n; r++) {
    finish[r] = firstReach(C, r * T, T, Q);
    K[r] = D >= 0 ? C[r * T + D] : 0;
  }
  const onTime = finish.filter((f) => f <= D).length / n;
  const dayOf = (i: number) => (Number.isFinite(i) ? days[i] : null);

  // bottleneck: hub that finished its Q-th component last; packing if kits finished after all hubs
  const names = [...input.hubs.map((h) => h.name), "Packing"];
  const share = new Array(names.length).fill(0);
  for (let r = 0; r < n; r++) {
    const hf = input.hubs.map((_, h) => firstReach(G, (h * n + r) * T, T, Q));
    const last = Math.max(...hf);
    let cand = hf.map((v, i) => (v === last ? i : -1)).filter((i) => i >= 0);
    if (finish[r] > last) cand = [names.length - 1];
    for (const c of cand) share[c] += 1 / cand.length;
  }
  const bottleneck: Record<string, number> = {};
  names.forEach((nm, i) => (bottleneck[nm] = share[i] / n));

  // percentile curves for the fan chart (one sort per day)
  const ps = [0.1, 0.2, 0.5, 0.8, 0.9];
  const curves5: number[][] = ps.map(() => []);
  const col = new Float64Array(n);
  for (let t = 0; t < T; t++) {
    for (let r = 0; r < n; r++) col[r] = C[r * T + t];
    col.sort();
    ps.forEach((p, i) => curves5[i].push(col[Math.min(n - 1, Math.floor(p * (n - 1)))]));
  }
  let det = { kitsByDeadline: 0, finishDate: null as string | null };
  let detCurve: number[] = [];
  if (detRaw) {
    detCurve = Array.from(detRaw.C);
    det = { kitsByDeadline: D >= 0 ? detRaw.C[D] : 0, finishDate: dayOf(firstReach(detRaw.C, 0, T, Q)) };
  }
  return {
    days, deadlineIndex: D, deterministic: det,
    pOnTime: onTime,
    p50: dayOf(pctlDay(finish, 0.5)),
    p80: dayOf(pctlDay(finish, input.threshold)),
    qSafe: qSafe(K, input.threshold),
    bottleneck,
    kitsByDeadline: K,
    mcStdErr: Math.sqrt((onTime * (1 - onTime)) / n),
    curves: { p10: curves5[0], p20: curves5[1], p50: curves5[2], p80: curves5[3], p90: curves5[4], det: detCurve },
    runtimeMs: startedAt !== undefined ? Date.now() - startedAt : 0,
  };
}

/** The one function the app calls. */
export function simulate(input: EngineInput, state?: ActualState): EngineOutput {
  assertValid(input); // runCore assumes validated input; every app path goes through here
  const t0 = Date.now();
  const raw = runCore(input, { state });
  const det = runCore(input, { deterministic: true, state });
  return analyse(input, raw, det, t0);
}
