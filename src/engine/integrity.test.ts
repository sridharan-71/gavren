// Regression tests for the issues found in the external review (1 Dec 2026).
import { describe, expect, test } from "vitest";
import { analyse, qSafe, runCore, simulate } from "./simulate";
import { clone, demoInput } from "./scenario";
import { fromLogs, generateDemoLog, InvalidLogError, validateLogs } from "./repromise";
import { standardLevers } from "./levers";
import { InvalidInputError, validateEngineInput } from "./validate";
import { u } from "./rng";

describe("input validation", () => {
  test("demo input is valid", () => expect(validateEngineInput(demoInput)).toEqual([]));
  test("impossible inputs are rejected, not simulated", () => {
    const i = clone(demoInput);
    i.hubs[0].attendance = 1.35;
    i.hubs[0].stages[0].reject = { min: 0.4, max: 0.1 };
    i.hubs[1].stages[0].rate = { min: 15, likely: 4, max: 8 };
    i.hubs[2].material.yield = { min: -0.5, max: 1.4 };
    i.hubs[1].stages[1].artisans = -2;
    const e = validateEngineInput(i);
    expect(e.length).toBe(5);
    expect(() => simulate(i)).toThrow(InvalidInputError);
  });
  test("threshold and dates are checked", () => {
    expect(validateEngineInput({ ...clone(demoInput), threshold: 1.1 }).length).toBe(1);
    expect(validateEngineInput({ ...clone(demoInput), deadline: "2026-11-01" }).length).toBe(1);
  });
});

describe("Q_safe guards", () => {
  test("exact order statistic at the boundary", () => {
    expect(qSafe([100, 100, 90, 80, 70], 0.8)).toBe(80);
    expect(qSafe([100, 90, 80, 70, 60], 0.8)).toBe(70);
  });
  test("invalid threshold or empty sample throws instead of NaN", () => {
    expect(() => qSafe([], 0.8)).toThrow();
    expect(() => qSafe([1, 2, 3], 0)).toThrow();
    expect(() => qSafe([1, 2, 3], 1.1)).toThrow();
  });
});

describe("common random numbers", () => {
  test("component curves are identical for the same seed", () => {
    const a = runCore({ ...clone(demoInput), n: 100 }), b = runCore({ ...clone(demoInput), n: 100 });
    expect(Array.from(a.G)).toEqual(Array.from(b.G));
  });
  test("an artisan's draws do not depend on how many others there are", () => {
    // draws are a function of coordinates only: same (run, hub, stage, day, slot) -> same number
    expect(u(7, 1, 3, 1, 0, 12, 4)).toBe(u(7, 1, 3, 1, 0, 12, 4));
    expect(u(7, 1, 3, 1, 0, 12, 4)).not.toBe(u(7, 1, 3, 1, 0, 12, 5));
  });
});

describe("re-promise integrity", () => {
  test("partial material receipt keeps the unreceived balance", () => {
    const logs = generateDemoLog(demoInput, 3);
    const expected = 720; // 800 raw x mid yield 0.90
    logs.forEach((l) => (l.hubs[0].materialUsable = 0));
    logs[2].hubs[0].materialUsable = 200;
    const { state } = fromLogs(demoInput, logs);
    expect(state.hubs[0].pending).toBe(expected - 200);
  });
  test("today is found by date, so opening an earlier Sunday does not shift the logs", () => {
    const logs = generateDemoLog(demoInput, 14);
    const cal = clone(demoInput);
    cal.extraWorkdays = ["2026-12-06"]; // a Sunday before the last log, with no log
    const { state, warnings } = fromLogs(cal, logs);
    expect(state.todayIndex).toBe(15); // 16 Dec is index 14 in this calendar -> today = 15
    expect(warnings.some((w) => w.startsWith("2026-12-06"))).toBe(true);
    expect(state.packedHistory!.length).toBe(15);
    expect(state.packedHistory![14]).toBe(state.packed);
  });
  test("duplicate, out-of-order and non-working dates are errors", () => {
    const logs = generateDemoLog(demoInput, 3);
    expect(validateLogs(demoInput, [logs[0], logs[0]]).errors.length).toBeGreaterThan(0);
    expect(validateLogs(demoInput, [logs[1], logs[0]]).errors.length).toBeGreaterThan(0);
    const sunday = clone(logs[0]); sunday.date = "2026-12-06";
    expect(validateLogs(demoInput, [sunday]).errors.length).toBeGreaterThan(0);
  });
  test("impossible quantities are rejected instead of creating negative buffers", () => {
    const base = generateDemoLog(demoInput, 2);
    const cases: ((l: ReturnType<typeof generateDemoLog>) => void)[] = [
      (l) => (l[0].hubs[1].stages[1].done = 500),          // stage 2 more than stage 1 produced
      (l) => (l[0].hubs[0].stages[0].rejected = l[0].hubs[0].stages[0].done + 1),
      (l) => (l[0].hubs[1].stages[0].present = 99),        // more present than the team
      (l) => (l[0].hubs[0].stages[0].done = -5),
      (l) => (l[1].packed = 5000),                         // more kits than finished parts
    ];
    for (const mutate of cases) {
      const l = clone(base); mutate(l);
      expect(() => fromLogs(demoInput, l)).toThrow(InvalidLogError);
    }
  });
  test("all actual buffers are non-negative for valid logs", () => {
    const { state } = fromLogs(demoInput, generateDemoLog(demoInput, 14));
    state.hubs.forEach((h) => h.buffers.forEach((b) => expect(b).toBeGreaterThanOrEqual(0)));
  });
  test("trainees added at re-promise ramp from today, so they help less than trained artisans", () => {
    const { input, state } = fromLogs(demoInput, generateDemoLog(demoInput, 14));
    const lv = standardLevers(input, undefined, state.todayIndex);
    const train = lv.find((l) => l.id === "train3-1")!.apply(input);
    expect(train.hubs[1].stages[0].traineeStartIndex).toBe(14);
    const trained = clone(input); trained.hubs[1].stages[0].artisans += 3;
    const q = (i: typeof input) => analyse(i, runCore({ ...i, n: 1000 }, { state })).qSafe;
    expect(q(train)).toBeLessThan(q(trained));
    expect(q(train)).toBeGreaterThanOrEqual(q(input));
  });
});
