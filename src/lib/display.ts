// Display rules (doc section 8.1): no false precision. The VERDICT always uses unrounded values.

export function pct(p: number): string {
  if (p < 0.05) return "under 5%";
  if (p > 0.95) return "over 95%";
  return `about ${Math.round(p * 20) * 5}%`;
}
export const pctShort = (p: number) => (p < 0.05 ? "<5%" : p > 0.95 ? ">95%" : `~${Math.round(p * 20) * 5}%`);
export const exactPct = (p: number) => `${(p * 100).toFixed(1)}%`;

/** Quantities shown to people are rounded DOWN to 50, so a "safe" number stays safe. */
export const safeQty = (q: number) => Math.max(0, Math.floor(q / 50) * 50);
export const n = (x: number) => Math.round(x).toLocaleString("en-IN");

export type Verdict = "commit" | "counter" | "decline";
export function verdict(pOnTime: number, qSafe: number, qty: number, threshold: number): Verdict {
  if (pOnTime >= threshold) return "commit";
  if (qSafe < 0.5 * qty) return "decline";
  return "counter";
}

export const verdictText: Record<Verdict, { title: string; tone: string }> = {
  commit: { title: "Safe to promise", tone: "commit" },
  counter: { title: "Unlikely as asked: counteroffer", tone: "counter" },
  decline: { title: "Not feasible: decline or renegotiate", tone: "decline" },
};
