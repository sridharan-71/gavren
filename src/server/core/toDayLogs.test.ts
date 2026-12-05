import { describe, expect, it } from "vitest";
import { demoInput, clone } from "@/engine/scenario";
import { fromLogs, generateDemoLog, validateLogs } from "@/engine/repromise";
import type { PackLogRow, StageLogRow } from "@/contracts";
import { fromDayLogs, LogShapeError, toDayLogs } from "./toDayLogs";

let k = 0;
const stage = (o: Partial<StageLogRow> & Pick<StageLogRow, "date" | "hubCode" | "stageIndex">): StageLogRow => ({
  id: `s${++k}`, orderId: "o", present: 3, done: 10, rejected: 1, starved: false, materialUsable: 0, source: "web", clientEventId: `c${k}`, ...o,
});
const pack = (date: string, packed: number): PackLogRow => ({ id: `p${++k}`, orderId: "o", date, packed, source: "web", clientEventId: `c${k}` });

describe("toDayLogs", () => {
  it("returns no days for no rows", () => {
    expect(toDayLogs(demoInput, [], [])).toEqual([]);
  });

  it("builds one day per logged date, in date order, with zeros for stages without a row", () => {
    const days = toDayLogs(demoInput, [
      stage({ date: "2026-12-02", hubCode: "B", stageIndex: 1, done: 7, rejected: 0 }),
      stage({ date: "2026-12-01", hubCode: "A", stageIndex: 0, present: 6, done: 40, rejected: 2, starved: true }),
    ], []);
    expect(days.map((d) => d.date)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(days[0].hubs).toHaveLength(3);
    expect(days[0].hubs[0].stages[0]).toEqual({ present: 6, done: 40, rejected: 2, starved: true });
    expect(days[0].hubs[0].stages[1]).toEqual({ present: 0, done: 0, rejected: 0, starved: false });
    expect(days[0].hubs[1].stages).toEqual([{ present: 0, done: 0, rejected: 0, starved: false }, { present: 0, done: 0, rejected: 0, starved: false }]);
    expect(days[1].hubs[1].stages[1]).toMatchObject({ done: 7 });
    expect(days[0].packed).toBe(0);
  });

  it("maps hub codes by position (A, B, C) and sums material per hub and day", () => {
    const days = toDayLogs(demoInput, [
      stage({ date: "2026-12-01", hubCode: "C", stageIndex: 0, materialUsable: 30 }),
      stage({ date: "2026-12-01", hubCode: "C", stageIndex: 1, materialUsable: 5, present: 1 }),
      stage({ date: "2026-12-01", hubCode: "A", stageIndex: 0, materialUsable: 12 }),
    ], []);
    expect(days[0].hubs.map((h) => h.materialUsable)).toEqual([12, 0, 35]);
  });

  it("adds a day for a pack-only date and puts packed kits on the right day", () => {
    const days = toDayLogs(demoInput, [stage({ date: "2026-12-01", hubCode: "A", stageIndex: 0 })], [pack("2026-12-03", 0), pack("2026-12-01", 4)]);
    expect(days.map((d) => [d.date, d.packed])).toEqual([["2026-12-01", 4], ["2026-12-03", 0]]);
  });

  it("rejects rows that do not fit the setup (unknown stage, missing hub)", () => {
    expect(() => toDayLogs(demoInput, [stage({ date: "2026-12-01", hubCode: "A", stageIndex: 2 })], [])).toThrow(LogShapeError);
    const twoHubs = clone(demoInput); twoHubs.hubs.pop();
    expect(() => toDayLogs(twoHubs, [stage({ date: "2026-12-01", hubCode: "C", stageIndex: 0 })], [])).toThrow(/hub C/);
  });

  it("round-trips the engine's own logs exactly (fromDayLogs → toDayLogs)", () => {
    const logs = generateDemoLog(demoInput, 9);
    const { stages, packs } = fromDayLogs(logs);
    const rows = stages.map((s) => stage(s));
    const back = toDayLogs(demoInput, rows, packs.map((p) => pack(p.date, p.packed)));
    expect(back).toEqual(logs.map((l) => ({ ...l, hubs: l.hubs.map((h) => ({ ...h, stages: h.stages.map((s) => ({ ...s, starved: !!s.starved })) })) })));
    expect(validateLogs(demoInput, back).errors).toEqual([]);
    // and the engine reaches the same frozen state from either form
    expect(fromLogs(demoInput, back).state).toEqual(fromLogs(demoInput, logs).state);
  });
});
