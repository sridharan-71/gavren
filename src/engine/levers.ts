import { workingDays } from "./calendar";
import { clone } from "./scenario";
import type { EngineInput } from "./types";

export interface Lever {
  id: string;
  label: string;
  apply: (i: EngineInput) => EngineInput;
}

/** Sundays between start and deadline that are not yet working days. */
export function closedSundays(i: EngineInput): string[] {
  const out: string[] = [];
  let ms = Date.parse(i.start + "T00:00:00Z");
  const end = Date.parse(i.deadline + "T00:00:00Z");
  while (ms <= end) {
    const d = new Date(ms);
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 && !i.extraWorkdays.includes(iso) && !i.holidays.includes(iso)) out.push(iso);
    ms += 86_400_000;
  }
  return out;
}

/**
 * Standard fix ladder: for each hub, add people to its slowest stage (by mean capacity),
 * add trainees, expedite its delivery, and open Sundays for everyone.
 */
export function standardLevers(base: EngineInput, todayIso?: string, todayIndex = 0): Lever[] {
  const levers: Lever[] = [];
  base.hubs.forEach((hub, h) => {
    // slowest stage by average daily capacity (batch stages use days per week)
    let worst = 0, worstCap = Infinity;
    hub.stages.forEach((s, k) => {
      const perWeek = s.batchWeekdays?.length ? s.batchWeekdays.length : 6;
      const cap = s.artisans * ((s.rate.min + s.rate.likely + s.rate.max) / 3) * perWeek;
      if (cap < worstCap) { worstCap = cap; worst = k; }
    });
    const stg = hub.stages[worst];
    if (!stg.batchWeekdays?.length) {
      levers.push({ id: `add2-${h}`, label: `+2 trained artisans: ${hub.name} ${stg.name}`, apply: (i) => { const c = clone(i); c.hubs[h].stages[worst].artisans += 2; return c; } });
      // new trainees start today and ramp up from today (not from the start of the order).
      // Skipped if the stage already has trainees with a different start day (one cohort per stage).
      if (stg.trainees === 0 || (stg.traineeStartIndex ?? 0) === todayIndex)
        levers.push({ id: `train3-${h}`, label: `+3 trainees (ramping): ${hub.name} ${stg.name}`, apply: (i) => { const c = clone(i); c.hubs[h].stages[worst].trainees += 3; c.hubs[h].stages[worst].traineeStartIndex = todayIndex; return c; } });
    }
    if (hub.material.deliveryQty > 0) {
      levers.push({ id: `exp-${h}`, label: `Expedite ${hub.material.name.toLowerCase()} delivery (${hub.name})`, apply: (i) => { const c = clone(i); c.hubs[h].material.leadDays = { min: 2, likely: 3, max: 5 }; return c; } });
    }
  });
  // second stage of the hub most often slow, e.g. +1 polisher
  base.hubs.forEach((hub, h) => {
    hub.stages.forEach((s, k) => {
      if (k > 0 && !s.batchWeekdays?.length) levers.push({ id: `add1-${h}-${k}`, label: `+1 artisan: ${hub.name} ${s.name}`, apply: (i) => { const c = clone(i); c.hubs[h].stages[k].artisans += 1; return c; } });
    });
  });
  const sundays = closedSundays(base).filter((d) => !todayIso || d >= todayIso);
  if (sundays.length >= 2) {
    const pick = [sundays[Math.floor(sundays.length / 3)], sundays[Math.floor((2 * sundays.length) / 3)]];
    if (sundays.length > 2) levers.push({ id: "sunall", label: `Open all ${sundays.length} remaining Sundays`, apply: (i) => { const c = clone(i); c.extraWorkdays = [...c.extraWorkdays, ...sundays]; return c; } });
    levers.push({ id: "sun2", label: `Open 2 Sundays (${pick.map(short).join(", ")})`, apply: (i) => { const c = clone(i); c.extraWorkdays = [...c.extraWorkdays, ...pick]; return c; } });
  }
  return levers;
}

const short = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function combine(levers: Lever[]): Lever {
  return { id: levers.map((l) => l.id).join("+"), label: levers.map((l) => l.label).join(" + "), apply: (i) => levers.reduce((acc, l) => l.apply(acc), i) };
}

export { workingDays };
