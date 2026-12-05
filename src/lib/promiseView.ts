// Turns a stored promise snapshot back into the engine's output shape, so the existing result views
// can draw it without running the engine again.
import type { EngineOutput } from "@/engine/types";
import type { PromiseWithDetail } from "@/contracts";

export function storedOutput(p: PromiseWithDetail): EngineOutput | null {
  const d = p.detail;
  if (!d) return null;
  return {
    days: d.days, deadlineIndex: d.deadlineIndex, deterministic: d.deterministic, pOnTime: p.pOnTime, p50: p.p50, p80: p.p80, qSafe: p.qSafe,
    bottleneck: d.bottleneck, kitsByDeadline: Float64Array.from(d.kitsByDeadline), mcStdErr: d.mcStdErr, curves: d.curves, runtimeMs: d.runtimeMs,
  };
}
