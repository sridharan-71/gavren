// Feasibility and re-promise. The server runs the engine itself and stores the result, so the numbers
// in a promise can never be supplied or edited by the browser.
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import { NewPromiseSnapshot, type PromiseDetail, type PromiseSnapshot, type PromiseWithDetail } from "@/contracts";
import { simulate } from "@/engine/simulate";
import { combine, standardLevers } from "@/engine/levers";
import { fromLogs, InvalidLogError, type Learned } from "@/engine/repromise";
import { fmt, workingDays } from "@/engine/calendar";
import { InvalidInputError } from "@/engine/validate";
import type { ActualState, EngineInput, EngineOutput } from "@/engine/types";
import { n, pct, safeQty, verdict, type Verdict } from "@/lib/display";
import { appendEvent, iso, num, requireOrderRow, type Actor } from "./util";
import { getConfig, orderInput } from "./config";
import { loadLogRows } from "./logs";
import { HUB_CODES, LogShapeError, toDayLogs } from "./toDayLogs";

/** What to offer the buyer, in words. Mirrors the options on the order page. */
export function offerFor(input: EngineInput, out: Pick<EngineOutput, "pOnTime" | "qSafe" | "p80">): { decision: Verdict; offerLabel: string } {
  const decision = verdict(out.pOnTime, out.qSafe, input.qty, input.threshold);
  const q = input.qty, qs = safeQty(out.qSafe), dl = fmt(input.deadline);
  if (decision === "commit") return { decision, offerLabel: `${n(q)} kits by ${dl}` };
  if (decision === "decline") return { decision, offerLabel: `Decline as asked (safe: ${n(qs)} kits by ${dl})` };
  if (out.p80 && qs > 0 && qs < q) return { decision, offerLabel: `${n(qs)} by ${dl} + ${n(q - qs)} by ${fmt(out.p80)}` };
  if (out.p80) return { decision, offerLabel: `${n(q)} kits by ${fmt(out.p80)}` };
  return { decision, offerLabel: `${n(qs)} kits by ${dl}` };
}

const topBottleneck = (b: Record<string, number>) => Object.entries(b).sort((a, z) => z[1] - a[1])[0];

interface Prev { pOnTime: number; qSafe: number; p80: string | null }

/** Plain-English reason for a re-promise: what moved and why (from the learned rates and attendance). */
export function repromiseReason(o: {
  prev: Prev | null; out: Pick<EngineOutput, "pOnTime" | "qSafe" | "p80">; qty: number; loggedDays: number; lastLogDate: string;
  packed: number; learned: Learned[]; attendance: { hub: string; prior: number; observed: number | null }[];
}): string {
  const parts: string[] = [];
  parts.push(`Re-promise from ${o.loggedDays} logged working day${o.loggedDays === 1 ? "" : "s"} up to ${fmt(o.lastLogDate)} (${n(o.packed)} of ${n(o.qty)} kits packed).`);
  if (o.prev) {
    const moved = Math.round((o.out.pOnTime - o.prev.pOnTime) * 100);
    const qtyMove = safeQty(o.prev.qSafe) === safeQty(o.out.qSafe)
      ? `safe quantity stays at ${n(safeQty(o.out.qSafe))} kits`
      : `safe quantity ${n(safeQty(o.prev.qSafe))} → ${n(safeQty(o.out.qSafe))} kits`;
    const same = moved === 0 || pct(o.prev.pOnTime) === pct(o.out.pOnTime); // e.g. both display as "over 95%"
    parts.push(same
      ? `On-time chance is unchanged at ${pct(o.out.pOnTime)}; ${qtyMove}.`
      : `On-time chance ${moved < 0 ? "fell" : "rose"} from ${pct(o.prev.pOnTime)} to ${pct(o.out.pOnTime)}; ${qtyMove}.`);
  } else parts.push(`On-time chance is ${pct(o.out.pOnTime)}.`);
  const slow = o.learned.filter((l) => l.observed !== null && l.observed < l.prior * 0.95).sort((a, b) => a.observed! / a.prior - b.observed! / b.prior);
  const fast = o.learned.filter((l) => l.observed !== null && l.observed > l.prior * 1.05);
  for (const l of slow.slice(0, 2)) parts.push(`${l.hub} ${l.stage.toLowerCase()} is running at ${Math.round((l.observed! / l.prior) * 100)}% of plan.`);
  const lowAtt = o.attendance.filter((a) => a.observed !== null && a.observed < a.prior - 0.03);
  for (const a of lowAtt) parts.push(`${a.hub} attendance is ${Math.round(a.observed! * 100)}%, planned ${Math.round(a.prior * 100)}%.`);
  if (!slow.length && fast.length) parts.push(`${fast[0].hub} ${fast[0].stage.toLowerCase()} is faster than planned.`);
  if (!slow.length && !fast.length && !lowAtt.length) parts.push("Logged output is close to plan; the change comes from replacing estimates with actual progress.");
  return parts.join(" ");
}

function detailOf(out: EngineOutput, extra: Pick<PromiseDetail, "todayIndex" | "learned" | "attendance" | "warnings">): PromiseDetail {
  return {
    days: out.days, deadlineIndex: out.deadlineIndex, deterministic: out.deterministic, bottleneck: out.bottleneck,
    kitsByDeadline: Array.from(out.kitsByDeadline), mcStdErr: out.mcStdErr, curves: out.curves, runtimeMs: out.runtimeMs, ...extra,
  };
}

interface SnapRow {
  id: string; order_id: string; kind: "initial" | "repromise"; decision: "commit" | "counter" | "decline"; offer_label: string;
  p_on_time: number; q_safe: number; p50: string | null; p80: string | null; seed: string | number; runs: number; inputs: EngineInput;
  levers: string[]; logged_days: number; reason: string | null; created_at: Date; detail?: PromiseDetail | null; state?: ActualState | null;
}
const SNAP_COLS = `id, order_id, kind, decision, offer_label, p_on_time, q_safe, p50::text as p50, p80::text as p80, seed, runs, inputs, levers, logged_days, reason, created_at`;
const toSnap = (r: SnapRow): PromiseSnapshot => ({
  id: r.id, orderId: r.order_id, kind: r.kind, decision: r.decision, offerLabel: r.offer_label, pOnTime: num(r.p_on_time), qSafe: num(r.q_safe),
  p50: r.p50, p80: r.p80, seed: num(r.seed), runs: num(r.runs), inputs: r.inputs, levers: r.levers ?? [], loggedDays: num(r.logged_days),
  reason: r.reason, createdAt: iso(r.created_at),
});

/** Promise history for an order, newest first. Only the newest carries the stored engine output. */
export async function listPromises(db: Db, enterpriseId: string, orderId: string): Promise<PromiseWithDetail[]> {
  await requireOrderRow(db, enterpriseId, orderId);
  const r = await db.query<SnapRow>(`select ${SNAP_COLS}, detail, state from promise_snapshot where order_id = $1 order by created_at desc, id desc`, [orderId]);
  return r.rows.map((row, i) => ({ ...toSnap(row), detail: i === 0 ? row.detail ?? null : null, state: i === 0 ? row.state ?? null : null }));
}

export async function getPromise(db: Db, enterpriseId: string, promiseId: string): Promise<PromiseWithDetail> {
  const r = await db.query<SnapRow>(
    `select ${SNAP_COLS}, detail, state from promise_snapshot
     where id = $1 and order_id in (select id from orders where enterprise_id = $2)`, [promiseId, enterpriseId]);
  if (!r.rows[0]) throw new ApiError("NOT_FOUND", "Promise not found.");
  return { ...toSnap(r.rows[0]), detail: r.rows[0].detail ?? null, state: r.rows[0].state ?? null };
}

/**
 * Computes and stores a promise for an order.
 * initial   → enterprise setup + order fields (+ chosen fix levers), simulated from the start.
 * repromise → same base, then logged actuals frozen and rates blended (engine fromLogs), simulated from "today".
 * Idempotent on clientEventId.
 */
export async function computePromise(db: Db, enterpriseId: string, orderId: string, body: unknown, actor: Actor): Promise<{ promise: PromiseWithDetail; replay: boolean }> {
  const p = NewPromiseSnapshot.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const v = p.data;
  const order = await requireOrderRow(db, enterpriseId, orderId);
  const existing = await db.query<{ id: string; order_id: string }>(`select id, order_id from promise_snapshot where client_event_id = $1`, [v.clientEventId]);
  if (existing.rows[0]) {
    if (existing.rows[0].order_id !== orderId) throw new ApiError("CONFLICT", "This request id was already used.");
    return { promise: await getPromise(db, enterpriseId, existing.rows[0].id), replay: true };
  }
  if (order.status === "cancelled" || order.status === "delivered") throw new ApiError("CONFLICT", `This order is ${order.status}; promises can no longer change.`);

  const cfg = await getConfig(db, enterpriseId);
  const base = orderInput(cfg.input, order);
  let input = base;
  let state: ActualState | undefined;
  let todayIso: string | undefined;
  let extra: Pick<PromiseDetail, "todayIndex" | "learned" | "attendance" | "warnings"> = { todayIndex: 0 };
  let loggedDays = 0;
  let reasonCtx: Omit<Parameters<typeof repromiseReason>[0], "prev" | "out"> | null = null;

  if (v.kind === "repromise") {
    const rows = await loadLogRows(db, orderId);
    let days;
    try { days = toDayLogs(base, rows.stages, rows.packs); } catch (e) {
      if (e instanceof LogShapeError) throw new ApiError("VALIDATION", "The stored logs do not match the production setup.", e.problems.map((m) => ({ path: "logs", message: m })));
      throw e;
    }
    if (!days.length) throw new ApiError("VALIDATION", "No daily logs yet. Record at least one day before re-promising.");
    let re;
    try { re = fromLogs(base, days); } catch (e) {
      if (e instanceof InvalidLogError) throw new ApiError("VALIDATION", "The logs have impossible numbers, so no re-promise was made.", e.errors.map((m) => ({ path: "logs", message: m })));
      throw e;
    }
    input = re.input; state = re.state; loggedDays = days.length;
    todayIso = workingDays(base.start, base.horizonDays, base.holidays, base.extraWorkdays)[re.state.todayIndex];
    // a hub with no rows on a logged day is counted as no work by the engine: say so plainly
    const gaps: string[] = [];
    for (const d of days) base.hubs.forEach((h, hi) => {
      if (!rows.stages.some((r) => r.date === d.date && r.hubCode === HUB_CODES[hi])) gaps.push(`${d.date}: no log from ${h.name}; counted as a day with no work.`);
    });
    extra = { todayIndex: re.state.todayIndex, learned: re.learned, attendance: re.attendance, warnings: [...re.warnings, ...gaps] };
    reasonCtx = { qty: base.qty, loggedDays, lastLogDate: days[days.length - 1].date, packed: re.state.packed, learned: re.learned, attendance: re.attendance };
  }

  // fix-ladder levers chosen by the operator (ids from standardLevers for this state)
  const available = standardLevers(input, todayIso, state?.todayIndex ?? 0);
  const unknown = v.levers.filter((id) => !available.some((l) => l.id === id));
  if (unknown.length) throw new ApiError("VALIDATION", "Some fixes are not available for this order.", unknown.map((id) => ({ path: "levers", message: `Unknown fix: ${id}` })));
  const chosen = available.filter((l) => v.levers.includes(l.id));
  if (chosen.length) input = combine(chosen).apply(input);

  let out: EngineOutput;
  try { out = simulate(input, state); } catch (e) {
    if (e instanceof InvalidInputError) throw new ApiError("VALIDATION", "The production setup has impossible values. Fix them on Setup.", e.errors.map((m) => ({ path: "input", message: m })));
    throw e;
  }
  const { decision, offerLabel } = offerFor(input, out);
  const prevRow = (await db.query<{ p_on_time: number; q_safe: number; p80: string | null }>(
    `select p_on_time, q_safe, p80::text as p80 from promise_snapshot where order_id = $1 order by created_at desc, id desc limit 1`, [orderId])).rows[0];
  const prev = prevRow ? { pOnTime: num(prevRow.p_on_time), qSafe: num(prevRow.q_safe), p80: prevRow.p80 } : null;
  const fixes = chosen.length ? ` Plan includes: ${chosen.map((l) => l.label).join("; ")}.` : "";
  let reason: string;
  if (reasonCtx) reason = repromiseReason({ ...reasonCtx, prev, out }) + fixes;
  else {
    const [hub, share] = topBottleneck(out.bottleneck) ?? ["", 0];
    reason = `Promise from the production setup: ${pct(out.pOnTime)} chance of ${n(base.qty)} kits by ${fmt(base.deadline)}.` +
      (hub ? ` Most often limited by ${hub} (${Math.round(share * 100)}% of runs).` : "") + fixes;
  }

  return db.transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(
      `insert into promise_snapshot(order_id, kind, decision, offer_label, p_on_time, q_safe, p50, p80, seed, runs, inputs, levers, logged_days, reason, client_event_id, detail, state)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16::jsonb,$17::jsonb)
       on conflict (client_event_id) do nothing returning id`,
      [orderId, v.kind, decision, offerLabel, out.pOnTime, out.qSafe, out.p50, out.p80, input.seed, input.n, JSON.stringify(input),
        chosen.map((l) => l.id), loggedDays, reason, v.clientEventId, JSON.stringify(detailOf(out, extra)), state ? JSON.stringify(state) : null]);
    if (!r.rows[0]) {
      const again = await tx.query<{ id: string; order_id: string }>(`select id, order_id from promise_snapshot where client_event_id = $1`, [v.clientEventId]);
      if (!again.rows[0] || again.rows[0].order_id !== orderId) throw new ApiError("CONFLICT", "This request id was already used.");
      return { promise: await getPromise(tx, enterpriseId, again.rows[0].id), replay: true };
    }
    await appendEvent(tx, { enterpriseId, orderId, type: "promise.computed",
      payload: { kind: v.kind, decision, offer: offerLabel, pOnTime: out.pOnTime, qSafe: out.qSafe, levers: chosen.map((l) => l.id), loggedDays }, actor });
    return { promise: await getPromise(tx, enterpriseId, r.rows[0].id), replay: false };
  });
}
