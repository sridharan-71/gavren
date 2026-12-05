// Hub allocation, acceptance and decline.
//
// Every kit needs one part from every hub (Hub A bowls, Hub B coaster sets, Hub C diya pairs), so an
// order is "allocated" by asking each hub to make its part. The default quantity per hub is the order
// quantity; the operator may change it. A hub that declines (with a reason) can be asked again with a
// revised quantity: the assignment goes back to "proposed" and the decline stays in the activity log.
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import { DecideAssignment, ProposeAssignments, type AllocationSuggestion, type HubAssignment, type HubCode } from "@/contracts";
import { triMean } from "@/engine/rng";
import { workingDays, indexOnOrBefore } from "@/engine/calendar";
import type { HubInput } from "@/engine/types";
import { appendEvent, deriveUuid, iso, isUuid, num, requireOrderRow, type Actor } from "./util";
import { getConfig, orderInput } from "./config";
import { listHubs } from "./hubs";
import { hubIndex } from "./toDayLogs";

interface Row { id: string; order_id: string; hub_id: string; code: HubCode; qty: number; status: HubAssignment["status"]; reason: string | null; decided_at: Date | null; source: HubAssignment["source"]; client_event_id: string }
const COLS = `a.id, a.order_id, a.hub_id, h.code, a.qty, a.status, a.reason, a.decided_at, a.source, a.client_event_id`;
const toA = (r: Row): HubAssignment => ({
  id: r.id, orderId: r.order_id, hubId: r.hub_id, hubCode: r.code, qty: num(r.qty), status: r.status, reason: r.reason,
  decidedAt: r.decided_at ? iso(r.decided_at) : null, source: r.source,
});

export async function listAssignments(db: Db, enterpriseId: string, orderId: string): Promise<HubAssignment[]> {
  await requireOrderRow(db, enterpriseId, orderId);
  const r = await db.query<Row>(`select ${COLS} from hub_assignment a join hub h on h.id = a.hub_id where a.order_id = $1 order by h.code`, [orderId]);
  return r.rows.map(toA);
}

/**
 * Planned good units per working day at the hub's slowest stage, from the setup's mean values:
 * people × mean rate × attendance × (1 − mid reject). Batch stages (e.g. kiln firing) count
 * output per firing × firings per 6-day week ÷ 6.
 */
export function hubDailyCapacity(hub: HubInput): number {
  let cap = Infinity;
  for (const s of hub.stages) {
    const keep = 1 - (s.reject.min + s.reject.max) / 2;
    const c = s.batchWeekdays?.length
      ? Math.max(1, s.artisans) * triMean(s.rate) * (s.batchWeekdays.length / 6) * keep
      : (s.artisans + s.trainees) * triMean(s.rate) * hub.attendance * keep;
    cap = Math.min(cap, c);
  }
  return Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : 0;
}

export async function suggestAllocation(db: Db, enterpriseId: string, orderId: string): Promise<AllocationSuggestion[]> {
  const order = await requireOrderRow(db, enterpriseId, orderId);
  const cfg = await getConfig(db, enterpriseId);
  const input = orderInput(cfg.input, order);
  const days = workingDays(input.start, input.horizonDays, input.holidays, input.extraWorkdays);
  const daysAvailable = indexOnOrBefore(days, input.deadline) + 1;
  const hubs = await listHubs(db, enterpriseId);
  return hubs.map((h) => {
    const hi = input.hubs[hubIndex(h.code)];
    const dailyCapacity = hi ? hubDailyCapacity(hi) : 0;
    return { hubId: h.id, hubCode: h.code, hubName: h.name, component: h.component, qty: order.qty, dailyCapacity,
      daysNeeded: dailyCapacity > 0 ? Math.ceil(order.qty / dailyCapacity) : 0, daysAvailable };
  });
}

/** Proposes (or re-proposes after a decline) each hub's part. Idempotent on clientEventId. */
export async function proposeAssignments(db: Db, enterpriseId: string, orderId: string, body: unknown, actor: Actor): Promise<{ assignments: HubAssignment[]; replay: boolean }> {
  const p = ProposeAssignments.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const v = p.data;
  const order = await requireOrderRow(db, enterpriseId, orderId);
  if (new Set(v.items.map((i) => i.hubId)).size !== v.items.length) throw new ApiError("VALIDATION", "Each hub can appear only once.");
  const rowIds = v.items.map((i) => deriveUuid(v.clientEventId, i.hubId));
  const seen = (await db.query<Row>(`select ${COLS} from hub_assignment a join hub h on h.id = a.hub_id where a.client_event_id = any($1::uuid[])`, [rowIds])).rows;
  if (seen.some((r) => r.order_id !== orderId)) throw new ApiError("CONFLICT", "This request id was already used for another order.");
  if (seen.length === rowIds.length) return { assignments: await listAssignments(db, enterpriseId, orderId), replay: true };
  if (order.status === "cancelled" || order.status === "delivered") throw new ApiError("CONFLICT", `This order is ${order.status}; hubs can no longer be changed.`);

  const hubs = await listHubs(db, enterpriseId);
  const current = await listAssignments(db, enterpriseId, orderId);
  const problems: string[] = [];
  for (const it of v.items) {
    const hub = hubs.find((h) => h.id === it.hubId);
    if (!hub) { problems.push("Unknown hub."); continue; }
    const cur = current.find((a) => a.hubId === it.hubId);
    if (cur?.status === "accepted" && cur.qty !== it.qty) problems.push(`${hub.name} has already accepted ${cur.qty}. It cannot be changed here.`);
  }
  if (problems.some((m) => m === "Unknown hub.")) throw new ApiError("NOT_FOUND", "Hub not found.");
  if (problems.length) throw new ApiError("CONFLICT", problems.join(" "));

  return db.transaction(async (tx) => {
    for (const [k, it] of v.items.entries()) {
      const cur = current.find((a) => a.hubId === it.hubId);
      if (cur?.status === "accepted") continue; // unchanged
      const hub = hubs.find((h) => h.id === it.hubId)!;
      await tx.query(
        `insert into hub_assignment(order_id, hub_id, qty, status, source, client_event_id) values ($1,$2,$3,'proposed',$4,$5)
         on conflict (order_id, hub_id) do update set qty = excluded.qty, status = 'proposed', reason = null, decided_at = null,
           source = excluded.source, client_event_id = excluded.client_event_id`,
        [orderId, it.hubId, it.qty, actor.source, rowIds[k]]);
      await appendEvent(tx, { enterpriseId, orderId, type: cur?.status === "declined" ? "assignment.reproposed" : "assignment.proposed",
        payload: { hub: hub.code, qty: it.qty, ...(cur?.status === "declined" ? { previousReason: cur.reason } : {}) }, actor });
    }
    return { assignments: await listAssignments(tx, enterpriseId, orderId), replay: false };
  });
}

/** Accept or decline (decline needs a reason). When every hub has accepted a promised order, it moves to production. */
export async function decideAssignment(db: Db, enterpriseId: string, assignmentId: string, body: unknown, actor: Actor): Promise<{ assignment: HubAssignment; replay: boolean }> {
  const p = DecideAssignment.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const v = p.data;
  if (!isUuid(assignmentId)) throw new ApiError("NOT_FOUND", "Assignment not found.");
  const r = await db.query<Row & { order_status: string }>(
    `select ${COLS}, o.status as order_status from hub_assignment a join hub h on h.id = a.hub_id join orders o on o.id = a.order_id
     where a.id = $1 and o.enterprise_id = $2`, [assignmentId, enterpriseId]);
  const row = r.rows[0];
  if (!row) throw new ApiError("NOT_FOUND", "Assignment not found.");
  if (row.status === v.status) return { assignment: toA(row), replay: true };
  if (row.status !== "proposed") throw new ApiError("CONFLICT", `This hub has already ${row.status} its part.`);
  if (row.order_status === "cancelled" || row.order_status === "delivered") throw new ApiError("CONFLICT", `This order is ${row.order_status}.`);
  const reason = v.status === "declined" ? v.reason : (v.reason || null);
  return db.transaction(async (tx) => {
    await tx.query(`update hub_assignment set status = $2, reason = $3, decided_at = now(), source = $4 where id = $1`, [assignmentId, v.status, reason, actor.source]);
    await appendEvent(tx, { enterpriseId, orderId: row.order_id, type: `assignment.${v.status}`, payload: { hub: row.code, qty: num(row.qty), ...(reason ? { reason } : {}) }, actor });
    if (v.status === "accepted" && row.order_status === "promised") {
      const c = (await tx.query<{ hubs: number; acc: number }>(
        `select (select count(*)::int from hub where enterprise_id = $1) as hubs,
                (select count(*)::int from hub_assignment where order_id = $2 and status = 'accepted') as acc`, [enterpriseId, row.order_id])).rows[0];
      if (c.acc >= c.hubs) {
        await tx.query(`update orders set status = 'in_production' where id = $1 and enterprise_id = $2`, [row.order_id, enterpriseId]);
        await appendEvent(tx, { enterpriseId, orderId: row.order_id, type: "order.status_changed", payload: { from: "promised", to: "in_production", why: "every hub accepted" }, actor: { label: "GAVREN", source: "system" } });
      }
    }
    const out = await tx.query<Row>(`select ${COLS} from hub_assignment a join hub h on h.id = a.hub_id where a.id = $1`, [assignmentId]);
    return { assignment: toA(out.rows[0]), replay: false };
  });
}
