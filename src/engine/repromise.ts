import { weekday, workingDays } from "./calendar";
import { floorQty, tri, triMean, u } from "./rng";
import { clone } from "./scenario";
import type { ActualState, EngineInput, Tri } from "./types";

/** One day's log for one stage. Entered by the hub coordinator. */
export interface StageLog {
  present: number;      // artisans who worked on this stage today (1 for a firing day)
  done: number;         // units processed (passed + rejected)
  rejected: number;     // units that failed inspection
  starved?: boolean;    // "ran out of work": today does not count towards learning the rate
}
export interface DayLog {
  date: string;
  hubs: { stages: StageLog[]; materialUsable: number }[];
  packed: number;       // kits packed today
}

/** Weighted mean of prior and observed. n0 = how many artisan-days the prior is worth. */
export function blendRate(prior: Tri, observedMean: number, nObs: number, n0 = 30): Tri {
  const m = triMean(prior);
  const blended = (n0 * m + nObs * observedMean) / (n0 + nObs);
  const f = blended / m;
  return { min: +(prior.min * f).toFixed(3), likely: +(prior.likely * f).toFixed(3), max: +(prior.max * f).toFixed(3) };
}

export interface Learned {
  hub: string; stage: string; prior: number; observed: number | null; blended: number; weight: number; nObs: number;
}

export interface LogCheck { errors: string[]; warnings: string[]; dayIndex: number[] }

/**
 * Check logs before they become facts.
 * Errors: impossible data (bad dates, rejected > done, more present than the team, a stage
 * processing units the previous stage never produced, packing more kits than finished parts).
 * Warnings: plausible but worth a look (a working day with no log, first stage using more
 * material than the estimated usable stock).
 */
export function validateLogs(base: EngineInput, logs: DayLog[]): LogCheck {
  const errors: string[] = [], warnings: string[] = [];
  const days = workingDays(base.start, base.horizonDays, base.holidays, base.extraWorkdays);
  const idx = new Map(days.map((d, i) => [d, i]));
  const dayIndex: number[] = [];
  let prev = -1;
  logs.forEach((l, i) => {
    const k = idx.get(l.date);
    if (k === undefined) { errors.push(`${l.date}: not a working day in the current calendar.`); dayIndex.push(-1); return; }
    if (k <= prev) errors.push(`${l.date}: logs must be in date order with no duplicate days.`);
    else if (k > prev + 1) for (let g = prev + 1; g < k; g++) warnings.push(`${days[g]}: no log. Treated as a day with no work.`);
    prev = Math.max(prev, k);
    dayIndex.push(k);
  });
  base.hubs.forEach((hub, h) => {
    const S = hub.stages.length;
    const m = hub.material;
    let rawHigh = floorQty(m.stock * m.yield.max);   // most usable stock we could have had
    const buf = new Array(S + 1).fill(0);
    let warnedRaw = false;
    logs.forEach((l) => {
      const hl = l.hubs[h];
      if (!hl || hl.stages.length !== S) { errors.push(`${l.date}: ${hub.name} log is missing or has the wrong stages.`); return; }
      if (!(hl.materialUsable >= 0)) errors.push(`${l.date}: ${hub.name} material received cannot be negative.`);
      rawHigh += Math.max(0, hl.materialUsable || 0);
      hub.stages.forEach((st, k) => {
        const x = hl.stages[k];
        const nm = `${l.date}: ${hub.name} ${st.name}`;
        if (![x.present, x.done, x.rejected].every((v) => Number.isInteger(v) && v >= 0)) { errors.push(`${nm}: counts must be whole numbers ≥ 0.`); return; }
        if (x.rejected > x.done) errors.push(`${nm}: rejected (${x.rejected}) is more than done (${x.done}).`);
        const team = st.batchWeekdays?.length ? Math.max(1, st.artisans) : st.artisans + st.trainees;
        if (x.present > team) errors.push(`${nm}: ${x.present} present but the team is ${team}.`);
        if (k === 0) {
          if (x.done > rawHigh && !warnedRaw) { warnings.push(`${nm}: used more material than the estimated usable stock. Check the stock count.`); warnedRaw = true; }
          rawHigh -= x.done;
        } else {
          if (x.done > buf[k] + 1e-9) errors.push(`${nm}: processed ${x.done} but only ${Math.floor(buf[k])} had come from ${hub.stages[k - 1].name}.`);
          buf[k] -= x.done;
        }
        buf[k + 1] += x.done - Math.min(x.rejected, x.done);
      });
      if (!(Number.isInteger(l.packed) && l.packed >= 0)) errors.push(`${l.date}: kits packed must be a whole number ≥ 0.`);
      else if (l.packed > buf[S] + 1e-9) errors.push(`${l.date}: packed ${l.packed} kits but ${hub.name} had only ${Math.floor(buf[S])} finished ${hub.component.toLowerCase()}s.`);
      buf[S] -= l.packed;
    });
  });
  return { errors: [...new Set(errors)], warnings, dayIndex };
}

export class InvalidLogError extends Error {
  constructor(public errors: string[]) { super(errors.join("\n")); this.name = "InvalidLogError"; }
}

/**
 * Freeze actuals and update inputs from logs.
 * Actuals: every unit logged is placed in exactly one buffer and is never simulated again.
 * "Today" is the working day after the last log date (by date, not by count of logs).
 */
export function fromLogs(base: EngineInput, logs: DayLog[]): { input: EngineInput; state: ActualState; learned: Learned[]; attendance: { hub: string; prior: number; observed: number | null; blended: number }[]; warnings: string[] } {
  const check = validateLogs(base, logs);
  if (check.errors.length) throw new InvalidLogError(check.errors);
  const input = clone(base);
  const todayIndex = logs.length ? Math.max(...check.dayIndex) + 1 : 0;
  const learned: Learned[] = [];
  const attendance: { hub: string; prior: number; observed: number | null; blended: number }[] = [];
  const state: ActualState = { todayIndex, packed: 0, hubs: [], packedHistory: new Array(todayIndex).fill(0) };
  logs.forEach((l, i) => { state.packed += l.packed; for (let t = check.dayIndex[i]; t < todayIndex; t++) state.packedHistory![t] += l.packed; });

  base.hubs.forEach((hub, h) => {
    const S = hub.stages.length;
    const m = hub.material;
    const yMid = (m.yield.min + m.yield.max) / 2;
    const leadMean = Math.round(triMean(m.leadDays));
    // deliveryQty is raw pieces; pending and materialUsable are usable pieces
    const expectedUsable = floorQty(m.deliveryQty * yMid);
    const received = logs.reduce((a, l) => a + (l.hubs[h]?.materialUsable ?? 0), 0);
    let raw = floorQty(m.stock * yMid) + received;
    const buffers = new Array(S + 1).fill(0);
    let made = 0;
    let presentSum = 0, slotDays = 0;
    hub.stages.forEach((s, k) => {
      let done = 0, rej = 0, pres = 0, learnDone = 0, learnPres = 0;
      for (const l of logs) {
        const sl = l.hubs[h].stages[k];
        done += sl.done; rej += sl.rejected; pres += sl.present;
        if (!sl.starved && sl.present > 0) { learnDone += sl.done; learnPres += sl.present; }
      }
      if (k === 0) raw -= done; else buffers[k] -= done;
      buffers[k + 1] += done - rej;
      if (k === S - 1) made += done - rej;
      // learn rate (units per present artisan-day, or per firing for batch stages)
      const isBatch = !!s.batchWeekdays?.length;
      const observed = learnPres > 0 ? learnDone / learnPres : null;
      const prior = triMean(s.rate);
      const nObs = learnPres;
      const n0 = isBatch ? 4 : 30;
      if (observed !== null) input.hubs[h].stages[k].rate = blendRate(s.rate, observed, nObs, n0);
      learned.push({ hub: hub.name, stage: s.name, prior, observed, blended: triMean(input.hubs[h].stages[k].rate), weight: nObs / (n0 + nObs), nObs });
      // learn reject rate (validated logs guarantee 0 <= observed <= 1)
      if (done > 0) {
        const obsRej = rej / done;
        const w = done / (done + 200);
        const mid = (s.reject.min + s.reject.max) / 2;
        const half = ((s.reject.max - s.reject.min) / 2) * (1 - w);
        const c = (1 - w) * mid + w * obsRej;
        input.hubs[h].stages[k].reject = { min: Math.max(0, +(c - half).toFixed(4)), max: Math.min(1, +(c + half).toFixed(4)) };
      }
      if (!isBatch) { presentSum += pres; slotDays += logs.length * (s.artisans + s.trainees); }
    });
    const obsAtt = slotDays > 0 ? presentSum / slotDays : null;
    const blendedAtt = obsAtt === null ? hub.attendance : (30 * hub.attendance + slotDays * obsAtt) / (30 + slotDays);
    input.hubs[h].attendance = +Math.min(1, blendedAtt).toFixed(3);
    attendance.push({ hub: hub.name, prior: hub.attendance, observed: obsAtt, blended: blendedAtt });
    // the team speed is now partly known: shrink the uncertainty as data accumulates
    input.hubs[h].rateUncertainty = +(hub.rateUncertainty * Math.sqrt(30 / (30 + Math.max(0, slotDays)))).toFixed(3);
    buffers[S] -= state.packed; // packed kits used one finished unit from every hub (validated >= 0)
    state.hubs.push({
      raw: Math.max(0, raw), // can only go below 0 if the stock estimate was low (a warning, not an error)
      pending: Math.max(0, expectedUsable - received),
      arrivalDay: Math.max(todayIndex, leadMean),
      buffers,
      made,
    });
  });
  return { input, state, learned, attendance, warnings: check.warnings };
}

/**
 * SYNTHETIC: produce a believable daily log for the demo, in which Hub B weaving runs
 * slower than planned. Uses its own seed, so it is not one of the simulated runs.
 */
export function generateDemoLog(base: EngineInput, nDays: number, slowHub = 1, slowFactor = 0.88, seed = 777): DayLog[] {
  const days = workingDays(base.start, base.horizonDays, base.holidays, base.extraWorkdays);
  const H = base.hubs.length;
  const raw = base.hubs.map((h) => floorQty(h.material.stock * (h.material.yield.min + h.material.yield.max) / 2));
  const buf = base.hubs.map((h) => new Array(h.stages.length + 1).fill(0));
  const logs: DayLog[] = [];
  for (let t = 0; t < nDays; t++) {
    const day: DayLog = { date: days[t], hubs: [], packed: 0 };
    for (let h = 0; h < H; h++) {
      const hub = base.hubs[h];
      const stages: StageLog[] = [];
      let usable = 0;
      const lead = Math.round(triMean(hub.material.leadDays));
      if (hub.material.deliveryQty > 0 && t === lead) {
        usable = floorQty(hub.material.deliveryQty * (hub.material.yield.min + hub.material.yield.max) / 2);
        raw[h] += usable;
      }
      hub.stages.forEach((s, k) => {
        if (s.batchWeekdays?.length && !s.batchWeekdays.includes(weekday(days[t]))) { stages.push({ present: 0, done: 0, rejected: 0 }); return; }
        let present = 0, cap = 0;
        for (let a = 0; a < s.artisans; a++) {
          if (u(seed, 1, 0, h, k, t, a) >= hub.attendance) continue;
          present++;
          cap += tri(u(seed, 2, 0, h, k, t, a), s.rate.min, s.rate.likely, s.rate.max) * (h === slowHub && k === 0 ? slowFactor : 1);
        }
        const src = k === 0 ? raw[h] : buf[h][k];
        const done = Math.floor(Math.min(cap, src));
        const rejected = Math.round(done * ((s.reject.min + s.reject.max) / 2) * (0.6 + 0.8 * u(seed, 3, 0, h, k, t)));
        if (k === 0) raw[h] -= done; else buf[h][k] -= done;
        buf[h][k + 1] += done - rejected;
        stages.push({ present: s.batchWeekdays?.length ? (present > 0 ? 1 : 0) : present, done, rejected, starved: cap > src + 0.5 });
      });
      day.hubs.push({ stages, materialUsable: usable });
    }
    const ready = Math.min(...buf.map((b, h) => b[base.hubs[h].stages.length]));
    const kits = Math.max(0, Math.floor(Math.min(triMean(base.packRate), ready)));
    buf.forEach((b, h) => (b[base.hubs[h].stages.length] -= kits));
    day.packed = kits;
    logs.push(day);
  }
  return logs;
}
