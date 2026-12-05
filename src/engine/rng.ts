// Counter-based random numbers.
//
// Instead of a stream (call next() again and again), every random number is a hash of
// (seed, stream, run, hub, stage, day, slot). The same coordinates always give the same
// number. This gives Common Random Numbers for free: artisan 3 at Hub B on day 12 of run 77
// gets the same attendance coin before and after a lever is applied, and adding a 13th
// artisan does not shift anyone else's draws. It also needs no memory for stored draws.

export const STREAM = { attend: 1, rate: 2, reject: 3, yield: 4, lead: 5, pack: 6, level: 7 } as const;

function mix(h: number): number {
  // final mixer from MurmurHash3 (fmix32)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Hash of all coordinates except the slot. Compute once per (run, hub, stage, day). */
export function prefix(seed: number, stream: number, run: number, hub = 0, stage = 0, day = 0): number {
  let h = mix(seed ^ 0x9e3779b9);
  h = mix(h ^ Math.imul(stream + 1, 0x27d4eb2d));
  h = mix(h ^ Math.imul(run + 1, 0x165667b1));
  h = mix(h ^ Math.imul(hub + 1, 0x61c88647));
  h = mix(h ^ Math.imul(stage + 1, 0x7feb352d));
  return mix(h ^ Math.imul(day + 1, 0x846ca68b));
}
/** Finish a prefix with the slot. u(...all, slot) === slot(prefix(...), slot). */
export const slot = (pre: number, s: number) => mix(pre ^ Math.imul(s + 1, 0x2c1b3c6d)) / 4294967296;

/** Uniform number in [0, 1) for the given coordinates. */
export function u(seed: number, stream: number, run: number, hub = 0, stage = 0, day = 0, slot = 0): number {
  return mix(prefix(seed, stream, run, hub, stage, day) ^ Math.imul(slot + 1, 0x2c1b3c6d)) / 4294967296;
}

/** Inverse CDF of the triangular distribution. */
export function tri(p: number, min: number, likely: number, max: number): number {
  if (max === min) return min;
  const c = (likely - min) / (max - min);
  return p < c
    ? min + Math.sqrt(p * (max - min) * (likely - min))
    : max - Math.sqrt((1 - p) * (max - min) * (max - likely));
}

export const triMean = (t: { min: number; likely: number; max: number }) => (t.min + t.likely + t.max) / 3;

/** floor() that ignores floating-point dust, e.g. 800 * 0.9 = 719.999... -> 720. */
export const floorQty = (x: number) => Math.floor(x + 1e-9);
