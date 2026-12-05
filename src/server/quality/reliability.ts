// Reliability profile from closed orders. Pure: no I/O.
//
// Definitions (shown to users on /reliability):
//  - Closed order: an order with a recorded delivery.
//  - On time: delivered on or before the deadline AND at least the promised quantity delivered.
//  - Defect rate: defective pieces found / pieces inspected, over all inspected lots of closed orders.
//  - 95% intervals: Wilson score interval, z = 1.959964 (two-sided 95% normal quantile).
//      Wilson, E. B. (1927) "Probable inference, the law of succession, and statistical inference", JASA 22:209–212.
//      Formula as given in https://en.wikipedia.org/wiki/Binomial_proportion_confidence_interval#Wilson_score_interval
//  - Calibration: closed orders grouped by the promised on-time probability into [0.5,0.7), [0.7,0.9), [0.9,1.0];
//    for each bin the mean promised probability is compared with the share actually on time.
//  - Brier score: mean of (promised probability − outcome)², outcome 1 = on time, 0 = not. Lower is better.
//    Shown only when at least 5 orders are closed (MIN_CLOSED_FOR_BRIER), otherwise null.
import type { ReliabilityRecord, ReliabilitySummary } from "@/contracts";

export const Z95 = 1.959964;
export const MIN_CLOSED_FOR_BRIER = 5;
export const BINS: readonly [number, number][] = [[0.5, 0.7], [0.7, 0.9], [0.9, 1.0]];

/** Wilson score 95% interval for x successes out of n. null when n = 0. */
export function wilson95(x: number, n: number): [number, number] | null {
  if (!Number.isInteger(x) || !Number.isInteger(n) || n < 0 || x < 0 || x > n) throw new RangeError("Need whole numbers with 0 ≤ x ≤ n.");
  if (n === 0) return null;
  const z2 = Z95 * Z95, p = x / n;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

/** On time = delivered on or before the deadline with at least the promised quantity. null while not delivered. */
export function isOnTime(r: Pick<ReliabilityRecord, "deadline" | "deliveredOn" | "qtyDelivered" | "promisedQty">): boolean | null {
  if (r.deliveredOn === null || r.qtyDelivered === null) return null;
  return r.deliveredOn <= r.deadline && r.qtyDelivered >= r.promisedQty;
}

const inBin = (p: number, [lo, hi]: [number, number]) => p >= lo && (hi >= 1 ? p <= hi : p < hi);

export function summarize(records: ReliabilityRecord[]): ReliabilitySummary {
  const closed = records.filter((r) => r.onTime !== null);
  const onTimeCount = closed.filter((r) => r.onTime).length;
  const units = closed.reduce((s, r) => s + r.unitsInspected, 0);
  const defects = closed.reduce((s, r) => s + r.defectsFound, 0);
  const calibration = BINS.map((bin) => {
    const inside = closed.filter((r) => inBin(r.promisedPOnTime, bin));
    const n = inside.length;
    return {
      bin: [bin[0], bin[1]] as [number, number], n,
      meanPromised: n ? inside.reduce((s, r) => s + r.promisedPOnTime, 0) / n : null,
      observedOnTime: n ? inside.filter((r) => r.onTime).length / n : null,
    };
  });
  const brier = closed.length >= MIN_CLOSED_FOR_BRIER
    ? closed.reduce((s, r) => s + (r.promisedPOnTime - (r.onTime ? 1 : 0)) ** 2, 0) / closed.length
    : null;
  return {
    orders: records.length,
    closed: closed.length,
    onTime: { rate: closed.length ? onTimeCount / closed.length : null, wilson95: wilson95(onTimeCount, closed.length) },
    defects: { rate: units ? defects / units : null, wilson95: units ? wilson95(Math.min(defects, units), units) : null },
    calibration,
    brier,
    synthetic: records.some((r) => r.dataOrigin === "synthetic"),
  };
}
