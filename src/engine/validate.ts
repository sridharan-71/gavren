// Engine boundary checks. Invalid inputs are rejected, never silently simulated.
import type { EngineInput, Range, Tri } from "./types";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const validTri = (t: Tri) => finite(t?.min) && finite(t?.likely) && finite(t?.max) && t.min >= 0 && t.min <= t.likely && t.likely <= t.max;
const validShare = (r: Range) => finite(r?.min) && finite(r?.max) && r.min >= 0 && r.min <= r.max && r.max <= 1;

export function validateEngineInput(i: EngineInput): string[] {
  const e: string[] = [];
  if (!Number.isInteger(i.qty) || i.qty <= 0) e.push("Order quantity must be a positive whole number.");
  if (!finite(i.threshold) || i.threshold <= 0 || i.threshold >= 1) e.push("Promise bar must be between 0 and 1 (e.g. 0.8).");
  if (!Number.isInteger(i.n) || i.n < 100 || i.n > 10000) e.push("Simulation runs must be a whole number from 100 to 10,000.");
  if (!Number.isInteger(i.horizonDays) || i.horizonDays < 1 || i.horizonDays > 400) e.push("Horizon must be 1 to 400 working days.");
  if (!ISO.test(i.start) || !ISO.test(i.deadline)) e.push("Start and deadline must be valid dates.");
  else if (i.deadline < i.start) e.push("Deadline must be on or after the start date.");
  if ([...i.holidays, ...i.extraWorkdays].some((d) => !ISO.test(d))) e.push("Holidays and extra working days must be dates (YYYY-MM-DD).");
  if (!validTri(i.packRate) || i.packRate.max <= 0) e.push("Packing desk output: need 0 ≤ min ≤ usual ≤ max, and max > 0.");
  if (!i.hubs.length) e.push("At least one hub is needed.");
  i.hubs.forEach((hub, h) => {
    const p = `${hub.name || `Hub ${h + 1}`}`;
    if (!finite(hub.attendance) || hub.attendance < 0 || hub.attendance > 1) e.push(`${p}: attendance must be between 0 and 1.`);
    if (!finite(hub.rateUncertainty) || hub.rateUncertainty < 0 || hub.rateUncertainty >= 1) e.push(`${p}: speed uncertainty must be at least 0 and below 1.`);
    const m = hub.material;
    if (!finite(m.stock) || m.stock < 0) e.push(`${p}: material on hand cannot be negative.`);
    if (!finite(m.deliveryQty) || m.deliveryQty < 0) e.push(`${p}: delivery quantity cannot be negative.`);
    if (!validShare(m.yield)) e.push(`${p}: usable share needs 0 ≤ min ≤ max ≤ 1.`);
    if (!validTri(m.leadDays)) e.push(`${p}: delivery lead time needs 0 ≤ min ≤ usual ≤ max.`);
    if (!hub.stages.length) e.push(`${p}: at least one stage is needed.`);
    hub.stages.forEach((s, k) => {
      const q = `${p} ${s.name || `stage ${k + 1}`}`;
      if (!Number.isInteger(s.artisans) || s.artisans < 0) e.push(`${q}: artisans must be a whole number ≥ 0.`);
      if (!Number.isInteger(s.trainees) || s.trainees < 0) e.push(`${q}: trainees must be a whole number ≥ 0.`);
      if (s.artisans + s.trainees > 200) e.push(`${q}: more than 200 people on one stage is not supported.`);
      if (!validTri(s.rate)) e.push(`${q}: output needs 0 ≤ min ≤ usual ≤ max.`);
      if (!validShare(s.reject)) e.push(`${q}: reject rate needs 0 ≤ min ≤ max ≤ 1.`);
      if (!finite(s.traineeStart) || s.traineeStart < 0 || s.traineeStart > 1) e.push(`${q}: trainee starting speed must be between 0 and 1.`);
      if (!finite(s.rampDays) || s.rampDays < 0) e.push(`${q}: ramp-up days cannot be negative.`);
      if (s.traineeStartIndex !== undefined && (!Number.isInteger(s.traineeStartIndex) || s.traineeStartIndex < 0)) e.push(`${q}: trainee start day is invalid.`);
      if (s.batchWeekdays?.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) e.push(`${q}: batch days must be weekdays.`);
    });
  });
  return e;
}

export class InvalidInputError extends Error {
  constructor(public errors: string[]) { super(errors.join("\n")); this.name = "InvalidInputError"; }
}

export function assertValid(i: EngineInput) {
  const e = validateEngineInput(i);
  if (e.length) throw new InvalidInputError(e);
}
