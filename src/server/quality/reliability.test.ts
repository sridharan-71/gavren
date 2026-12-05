import { describe, it, expect } from "vitest";
import type { ReliabilityRecord } from "@/contracts";
import { isOnTime, summarize, wilson95 } from "./reliability";

const rec = (p: number, onTime: boolean | null, extra: Partial<ReliabilityRecord> = {}): ReliabilityRecord => ({
  orderId: crypto.randomUUID(), promisedPOnTime: p, promisedQty: 100, deadline: "2026-11-30",
  deliveredOn: onTime === null ? null : "2026-11-30", qtyDelivered: onTime === null ? null : 100, onTime,
  unitsInspected: 0, defectsFound: 0, dataOrigin: "synthetic", ...extra,
});

describe("wilson95", () => {
  // Hand computation, z = 1.959964, z² = 3.841459:
  // 5/10: centre = (0.5 + 0.192073)/1.384146 = 0.5; half = 1.959964·√(0.025 + 0.0096037)/1.384146 = 0.364594/1.384146 = 0.263407 → [0.236593, 0.763407]
  it("5 of 10", () => {
    const [lo, hi] = wilson95(5, 10)!;
    expect(lo).toBeCloseTo(0.236593, 5); expect(hi).toBeCloseTo(0.763407, 5);
  });
  // 0/10: centre = 0.192073/1.384146 = 0.138767; half = 1.959964·√0.009604/1.384146 = 0.138767 → [0, 0.277534]
  it("0 of 10 and 10 of 10", () => {
    const [lo, hi] = wilson95(0, 10)!;
    expect(lo).toBeCloseTo(0, 6); expect(hi).toBeCloseTo(0.277534, 5);
    const [lo2, hi2] = wilson95(10, 10)!;
    expect(lo2).toBeCloseTo(0.722466, 5); expect(hi2).toBeCloseTo(1, 6);
  });
  // 4/5: p=0.8, z²/n = 0.768292, denom = 1.768292; centre = (0.8 + 0.384146)/1.768292 = 0.669656;
  // half = 1.959964·√(0.032 + 0.038415)/1.768292 = 1.959964·0.265358/1.768292 = 0.294122 → [0.375534, 0.963778]
  it("4 of 5", () => {
    const [lo, hi] = wilson95(4, 5)!;
    expect(lo).toBeCloseTo(0.375534, 4); expect(hi).toBeCloseTo(0.963778, 4);
  });
  it("n = 0 gives null; bad input throws", () => {
    expect(wilson95(0, 0)).toBeNull();
    expect(() => wilson95(3, 2)).toThrow(RangeError);
  });
});

describe("isOnTime", () => {
  it("needs the deadline and the full quantity", () => {
    expect(isOnTime({ deadline: "2026-11-30", deliveredOn: "2026-11-30", qtyDelivered: 100, promisedQty: 100 })).toBe(true);
    expect(isOnTime({ deadline: "2026-11-30", deliveredOn: "2026-12-01", qtyDelivered: 100, promisedQty: 100 })).toBe(false);
    expect(isOnTime({ deadline: "2026-11-30", deliveredOn: "2026-11-29", qtyDelivered: 99, promisedQty: 100 })).toBe(false);
    expect(isOnTime({ deadline: "2026-11-30", deliveredOn: null, qtyDelivered: null, promisedQty: 100 })).toBeNull();
  });
});

describe("summarize", () => {
  it("computes rates, bins and Brier by hand", () => {
    const records = [
      rec(0.95, true, { unitsInspected: 50, defectsFound: 2 }),
      rec(0.92, true, { unitsInspected: 50, defectsFound: 0 }),
      rec(0.8, false, { unitsInspected: 80, defectsFound: 3 }),
      rec(0.75, true),
      rec(0.6, false),
      rec(0.4, true),          // below every bin, still in Brier
      rec(0.9, null),          // not closed
    ];
    const s = summarize(records);
    expect(s.orders).toBe(7);
    expect(s.closed).toBe(6);
    expect(s.onTime.rate).toBeCloseTo(4 / 6, 10);
    expect(s.onTime.wilson95).toEqual(wilson95(4, 6));
    expect(s.defects.rate).toBeCloseTo(5 / 180, 10);
    expect(s.calibration).toEqual([
      { bin: [0.5, 0.7], n: 1, meanPromised: 0.6, observedOnTime: 0 },
      { bin: [0.7, 0.9], n: 2, meanPromised: expect.closeTo(0.775, 10), observedOnTime: 0.5 },
      { bin: [0.9, 1.0], n: 2, meanPromised: expect.closeTo(0.935, 10), observedOnTime: 1 },
    ]);
    // Brier: (0.05² + 0.08² + 0.8² + 0.25² + 0.6² + 0.6²)/6 = (0.0025+0.0064+0.64+0.0625+0.36+0.36)/6 = 1.4314/6
    expect(s.brier).toBeCloseTo(1.4314 / 6, 10);
    expect(s.synthetic).toBe(true);
  });
  it("puts 0.9 and 1.0 in the top bin and 0.7 in the middle bin", () => {
    const s = summarize([rec(0.9, true), rec(1.0, true), rec(0.7, true), rec(0.5, true)]);
    expect(s.calibration.map((c) => c.n)).toEqual([1, 1, 2]);
  });
  it("Brier is null with fewer than 5 closed orders; empty input is all null", () => {
    expect(summarize([rec(0.9, true), rec(0.8, false), rec(0.7, true), rec(0.6, true)]).brier).toBeNull();
    const e = summarize([]);
    expect(e).toMatchObject({ orders: 0, closed: 0, onTime: { rate: null, wilson95: null }, defects: { rate: null, wilson95: null }, brier: null, synthetic: false });
  });
  it("is not synthetic when every record is reported", () => {
    expect(summarize([rec(0.9, true, { dataOrigin: "reported" })]).synthetic).toBe(false);
  });
});
