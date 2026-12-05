// Read models: activity feed, full order detail, all promises across orders, dashboard.
import type { Db } from "@/server/db/client";
import { orderRef, type EventLogEntry, type HubCode, type OrderDetail, type OrderSummary, type PromiseSnapshot } from "@/contracts";
import { iso, num, requireOrderRow } from "./util";
import { getOrder, listOrders } from "./orders";
import { listHubs } from "./hubs";
import { listPromises } from "./promises";
import { listAssignments } from "./assignments";
import { loadLogRows } from "./logs";
import { getConfig, orderInput } from "./config";

interface EvRow { id: string; order_id: string | null; type: string; payload: Record<string, unknown>; actor_label: string; source: EventLogEntry["source"]; created_at: Date }
const toEv = (r: EvRow): EventLogEntry => ({ id: r.id, orderId: r.order_id, type: r.type, payload: r.payload ?? {}, actorLabel: r.actor_label, source: r.source, createdAt: iso(r.created_at) });

export async function listEvents(db: Db, enterpriseId: string, orderId: string | null, limit = 100): Promise<EventLogEntry[]> {
  if (orderId) await requireOrderRow(db, enterpriseId, orderId);
  const r = await db.query<EvRow>(
    `select id, order_id, type, payload, actor_label, source, created_at from event_log
     where enterprise_id = $1 and ($2::uuid is null or order_id = $2) order by created_at desc, id desc limit $3`,
    [enterpriseId, orderId, Math.min(500, Math.max(1, limit))]);
  return r.rows.map(toEv);
}

export async function getOrderDetail(db: Db, enterpriseId: string, orderId: string): Promise<OrderDetail> {
  const order = await getOrder(db, enterpriseId, orderId);
  const [hubs, promises, assignments, logs, events, cfg] = await Promise.all([
    listHubs(db, enterpriseId), listPromises(db, enterpriseId, orderId), listAssignments(db, enterpriseId, orderId),
    loadLogRows(db, orderId), listEvents(db, enterpriseId, orderId), getConfig(db, enterpriseId),
  ]);
  const declines = (await db.query<{ hub_id: string; code: HubCode; reason: string; at: Date }>(
    `select distinct on (h.id) h.id as hub_id, h.code, e.payload->>'reason' as reason, e.created_at as at
     from event_log e join hub h on h.enterprise_id = e.enterprise_id and h.code = e.payload->>'hub'
     where e.enterprise_id = $1 and e.order_id = $2 and e.type = 'assignment.declined'
     order by h.id, e.created_at desc`, [enterpriseId, orderId])).rows
    .map((d) => ({ hubId: d.hub_id, hubCode: d.code, reason: d.reason, at: iso(d.at) }));
  return {
    order, ref: orderRef(order.id), hubs, promises, assignments, declines, logs, events,
    configMeta: cfg.meta, baseInput: orderInput(cfg.input, order),
  };
}

export interface PromiseListItem extends Omit<PromiseSnapshot, "inputs"> { buyerName: string; orderQty: number; deadline: string; ref: string }

/** Every stored promise in the enterprise (history page), newest first. */
export async function listAllPromises(db: Db, enterpriseId: string, limit = 200): Promise<PromiseListItem[]> {
  const r = await db.query<{
    id: string; order_id: string; kind: "initial" | "repromise"; decision: "commit" | "counter" | "decline"; offer_label: string; p_on_time: number; q_safe: number;
    p50: string | null; p80: string | null; seed: string; runs: number; levers: string[]; logged_days: number; reason: string | null; created_at: Date;
    buyer_name: string; qty: number; deadline: string;
  }>(`select p.id, p.order_id, p.kind, p.decision, p.offer_label, p.p_on_time, p.q_safe, p.p50::text as p50, p.p80::text as p80, p.seed, p.runs, p.levers,
        p.logged_days, p.reason, p.created_at, o.buyer_name, o.qty, o.deadline::text as deadline
      from promise_snapshot p join orders o on o.id = p.order_id where o.enterprise_id = $1 order by p.created_at desc, p.id desc limit $2`, [enterpriseId, limit]);
  return r.rows.map((x) => ({
    id: x.id, orderId: x.order_id, kind: x.kind, decision: x.decision, offerLabel: x.offer_label, pOnTime: num(x.p_on_time), qSafe: num(x.q_safe),
    p50: x.p50, p80: x.p80, seed: num(x.seed), runs: num(x.runs), levers: x.levers ?? [], loggedDays: num(x.logged_days),
    reason: x.reason, createdAt: iso(x.created_at), buyerName: x.buyer_name, orderQty: num(x.qty), deadline: x.deadline, ref: orderRef(x.order_id),
  }));
}

export interface Dashboard {
  enterpriseName: string; synthetic: boolean;
  active: OrderSummary[];
  pendingDecisions: { assignmentId: string; orderId: string; ref: string; buyerName: string; hubCode: HubCode; hubName: string; qty: number }[];
  recentDeclines: { orderId: string; ref: string; hub: string; reason: string; at: string }[];
  liveDemoOrderId: string | null;
  counts: { draft: number; promised: number; in_production: number; delivered: number; cancelled: number };
}

export async function getDashboard(db: Db, enterpriseId: string): Promise<Dashboard> {
  const ent = (await db.query<{ name: string; data_origin: string }>(`select name, data_origin from enterprise where id = $1`, [enterpriseId])).rows[0];
  const orders = await listOrders(db, enterpriseId);
  const pend = await db.query<{ id: string; order_id: string; buyer_name: string; code: HubCode; name: string; qty: number }>(
    `select a.id, a.order_id, o.buyer_name, h.code, h.name, a.qty from hub_assignment a join orders o on o.id = a.order_id join hub h on h.id = a.hub_id
     where o.enterprise_id = $1 and a.status = 'proposed' and o.status in ('draft','promised','in_production') order by a.created_at`, [enterpriseId]);
  const dec = await listEvents(db, enterpriseId, null, 200);
  const counts = { draft: 0, promised: 0, in_production: 0, delivered: 0, cancelled: 0 };
  orders.forEach((o) => counts[o.status]++);
  const live = orders.find((o) => o.status === "in_production" && o.dataOrigin === "synthetic" && o.lastLogDate) ?? null;
  return {
    enterpriseName: ent?.name ?? "", synthetic: ent?.data_origin === "synthetic",
    active: orders.filter((o) => o.status === "draft" || o.status === "promised" || o.status === "in_production"),
    pendingDecisions: pend.rows.map((p) => ({ assignmentId: p.id, orderId: p.order_id, ref: orderRef(p.order_id), buyerName: p.buyer_name, hubCode: p.code, hubName: p.name, qty: num(p.qty) })),
    recentDeclines: dec.filter((e) => e.type === "assignment.declined" && e.orderId).slice(0, 5)
      .map((e) => ({ orderId: e.orderId!, ref: orderRef(e.orderId!), hub: String(e.payload.hub ?? ""), reason: String(e.payload.reason ?? ""), at: e.createdAt })),
    liveDemoOrderId: live?.id ?? null,
    counts,
  };
}
