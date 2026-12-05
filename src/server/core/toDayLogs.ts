// Rebuilds the engine's DayLog[] from stored per-stage rows. Pure: no I/O.
//
// Mapping rules
// - Hub codes map to engine hubs by position: A = hubs[0], B = hubs[1], C = hubs[2].
// - One DayLog per date that has at least one stage row or pack row, in date order.
// - A stage with no row on a logged date counts as no work (present 0, done 0, rejected 0).
// - materialUsable for a hub on a date = sum of material_usable over that hub's rows for the date.
// - packed for a date = sum of pack rows on that date (the table allows one per order and date).
import type { EngineInput } from "@/engine/types";
import type { DayLog } from "@/engine/repromise";
import type { HubCode, PackLogRow, StageLogRow, ToDayLogs } from "@/contracts";

export const HUB_CODES: HubCode[] = ["A", "B", "C"];
export const hubIndex = (code: HubCode) => HUB_CODES.indexOf(code);

export class LogShapeError extends Error {
  constructor(public problems: string[]) { super(problems.join("\n")); this.name = "LogShapeError"; }
}

export const toDayLogs: ToDayLogs = (input: EngineInput, stages: StageLogRow[], packs: PackLogRow[]): DayLog[] => {
  const problems: string[] = [];
  for (const r of stages) {
    const h = hubIndex(r.hubCode);
    const hub = input.hubs[h];
    if (!hub) { problems.push(`${r.date}: hub ${r.hubCode} is not in the production setup.`); continue; }
    if (!Number.isInteger(r.stageIndex) || r.stageIndex < 0 || r.stageIndex >= hub.stages.length)
      problems.push(`${r.date}: ${hub.name} has no stage ${r.stageIndex + 1}.`);
  }
  if (problems.length) throw new LogShapeError([...new Set(problems)]);

  const dates = [...new Set([...stages.map((r) => r.date), ...packs.map((p) => p.date)])].sort();
  const byKey = new Map<string, StageLogRow>();
  for (const r of stages) byKey.set(`${r.date}|${r.hubCode}|${r.stageIndex}`, r);

  return dates.map((date) => ({
    date,
    hubs: input.hubs.map((hub, h) => {
      const code = HUB_CODES[h];
      let materialUsable = 0;
      const st = hub.stages.map((_, k) => {
        const r = byKey.get(`${date}|${code}|${k}`);
        if (!r) return { present: 0, done: 0, rejected: 0, starved: false };
        materialUsable += r.materialUsable;
        return { present: r.present, done: r.done, rejected: r.rejected, starved: r.starved };
      });
      return { stages: st, materialUsable };
    }),
    packed: packs.filter((p) => p.date === date).reduce((a, p) => a + p.packed, 0),
  }));
};

/** The inverse, used by the seed and tests: one row per hub stage per day, plus one pack row per day. */
export function fromDayLogs(logs: DayLog[]): { stages: { date: string; hubCode: HubCode; stageIndex: number; present: number; done: number; rejected: number; starved: boolean; materialUsable: number }[]; packs: { date: string; packed: number }[] } {
  const stages: ReturnType<typeof fromDayLogs>["stages"] = [];
  const packs: { date: string; packed: number }[] = [];
  for (const l of logs) {
    l.hubs.forEach((h, hi) => h.stages.forEach((s, k) => stages.push({
      date: l.date, hubCode: HUB_CODES[hi], stageIndex: k, present: s.present, done: s.done, rejected: s.rejected,
      starved: !!s.starved, materialUsable: k === 0 ? h.materialUsable : 0,
    })));
    packs.push({ date: l.date, packed: l.packed });
  }
  return { stages, packs };
}
