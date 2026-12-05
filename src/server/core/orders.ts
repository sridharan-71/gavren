// Buyer orders: create (idempotent), list, detail, status changes. Every query is enterprise-scoped.
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import { NewOrder, ORDER_TRANSITIONS, orderRef, type Order, type OrderStatus, type OrderSummary } from "@/contracts";
import { workingDays } from "@/engine/calendar";
import { appendEvent, iso, num, requireOrderRow, type Actor } from "./util";
import { getConfig } from "./config";

const ORDER_COLS = `o.id, o.buyer_name, o.product, o.qty, o.start_date::text as start, o.deadline::text as deadline, o.threshold, o.status, o.data_origin, o.created_at`;

interface OrderRow { id: string; buyer_name: string; product: string; qty: number; start: string; deadline: string; threshold: string | number; status: OrderStatus; data_origin: Order["dataOrigin"]; created_at: Date }
export const toOrder = (r: OrderRow): Order => ({
  id: r.id, buyerName: r.buyer_name, product: r.product, qty: num(r.qty), start: r.start, deadline: r.deadline,
  threshold: num(r.threshold), status: r.status, dataOrigin: r.data_origin, createdAt: iso(r.created_at),
});

export async function createOrder(db: Db, enterpriseId: string, body: unknown, actor: Actor): Promise<{ order: Order; replay: boolean }> {
  const p = NewOrder.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const v = p.data;
  const existing = await db.query<OrderRow & { enterprise_id: string }>(`select ${ORDER_COLS}, o.enterprise_id from orders o where o.client_event_id = $1`, [v.clientEventId]);
  if (existing.rows[0]) {
    if (existing.rows[0].enterprise_id !== enterpriseId) throw new ApiError("CONFLICT", "This request id was already used. Reload the form and try again.");
    return { order: toOrder(existing.rows[0]), replay: true };
  }
  // the deadline must fall inside the simulated horizon, or the forecast would be cut off silently
  const cfg = await getConfig(db, enterpriseId);
  const days = workingDays(v.start, cfg.input.horizonDays, cfg.input.holidays, cfg.input.extraWorkdays);
  if (v.deadline > days[days.length - 1])
    throw new ApiError("VALIDATION", "Some fields are missing or invalid.", [{ path: "deadline", message: `The forecast covers ${cfg.input.horizonDays} working days from the start (to ${days[days.length - 1]}). Pick an earlier deadline or a later start.` }]);
  // a demo (synthetic) enterprise keeps every record labelled synthetic; a real one records what staff entered
  const ent = (await db.query<{ data_origin: Order["dataOrigin"] }>(`select data_origin from enterprise where id = $1`, [enterpriseId])).rows[0];
  const dataOrigin: Order["dataOrigin"] = ent?.data_origin === "synthetic" ? "synthetic" : "reported";
  return db.transaction(async (tx) => {
    const r = await tx.query<OrderRow>(
      `insert into orders as o (enterprise_id, buyer_name, product, qty, start_date, deadline, threshold, data_origin, client_event_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (client_event_id) do nothing returning ${ORDER_COLS}`,
      [enterpriseId, v.buyerName, v.product, v.qty, v.start, v.deadline, v.threshold, dataOrigin, v.clientEventId]);
    if (!r.rows[0]) { // lost a race with an identical retry
      const again = await tx.query<OrderRow & { enterprise_id: string }>(`select ${ORDER_COLS}, o.enterprise_id from orders o where o.client_event_id = $1`, [v.clientEventId]);
      if (!again.rows[0] || again.rows[0].enterprise_id !== enterpriseId) throw new ApiError("CONFLICT", "This request id was already used.");
      return { order: toOrder(again.rows[0]), replay: true };
    }
    const order = toOrder(r.rows[0]);
    await appendEvent(tx, { enterpriseId, orderId: order.id, type: "order.created", payload: { qty: order.qty, deadline: order.deadline, threshold: order.threshold }, actor });
    return { order, replay: false };
  });
}

export async function getOrder(db: Db, enterpriseId: string, orderId: string): Promise<Order> {
  await requireOrderRow(db, enterpriseId, orderId);
  const r = await db.query<OrderRow>(`select ${ORDER_COLS} from orders o where o.id = $1 and o.enterprise_id = $2`, [orderId, enterpriseId]);
  return toOrder(r.rows[0]);
}

export async function listOrders(db: Db, enterpriseId: string): Promise<OrderSummary[]> {
  const r = await db.query<OrderRow & {
    lp: { id: string; kind: "initial" | "repromise"; decision: "commit" | "counter" | "decline"; offer_label: string; p_on_time: number; q_safe: number; p50: string | null; p80: string | null; created_at: string; reason: string | null } | null;
    proposed: number; accepted: number; declined: number; packed: number; last_log: string | null;
  }>(`
    select ${ORDER_COLS},
      (select json_build_object('id', p.id, 'kind', p.kind, 'decision', p.decision, 'offer_label', p.offer_label, 'p_on_time', p.p_on_time,
              'q_safe', p.q_safe, 'p50', p.p50::text, 'p80', p.p80::text, 'created_at', p.created_at, 'reason', p.reason)
         from promise_snapshot p where p.order_id = o.id order by p.created_at desc, p.id desc limit 1) as lp,
      (select count(*)::int from hub_assignment a where a.order_id = o.id and a.status = 'proposed') as proposed,
      (select count(*)::int from hub_assignment a where a.order_id = o.id and a.status = 'accepted') as accepted,
      (select count(*)::int from hub_assignment a where a.order_id = o.id and a.status = 'declined') as declined,
      (select coalesce(sum(packed),0)::int from pack_log k where k.order_id = o.id) as packed,
      (select max(d)::text from (select max(log_date) d from stage_log s where s.order_id = o.id union all select max(log_date) from pack_log k2 where k2.order_id = o.id) x) as last_log
    from orders o where o.enterprise_id = $1 order by o.created_at desc`, [enterpriseId]);
  return r.rows.map((row) => ({
    ...toOrder(row), ref: orderRef(row.id),
    latestPromise: row.lp ? {
      id: row.lp.id, kind: row.lp.kind, decision: row.lp.decision, offerLabel: row.lp.offer_label, pOnTime: num(row.lp.p_on_time),
      qSafe: num(row.lp.q_safe), p50: row.lp.p50, p80: row.lp.p80, createdAt: new Date(row.lp.created_at).toISOString(), reason: row.lp.reason,
    } : null,
    assignments: { proposed: num(row.proposed), accepted: num(row.accepted), declined: num(row.declined) },
    packed: num(row.packed), lastLogDate: row.last_log,
  }));
}

/** Moves an order along draft → promised → in_production → delivered (or cancelled). */
export async function updateOrderStatus(db: Db, enterpriseId: string, orderId: string, to: OrderStatus, actor: Actor): Promise<Order> {
  const o = await requireOrderRow(db, enterpriseId, orderId);
  const from = o.status as OrderStatus;
  if (from === to) return getOrder(db, enterpriseId, orderId);
  if (!ORDER_TRANSITIONS[from].includes(to)) throw new ApiError("CONFLICT", `An order that is ${from.replace("_", " ")} cannot become ${to.replace("_", " ")}.`);
  if (to === "promised") {
    const c = (await db.query<{ c: number }>(`select count(*)::int c from promise_snapshot where order_id = $1`, [orderId])).rows[0].c;
    if (!c) throw new ApiError("CONFLICT", "Check feasibility first: there is no promise for this order yet.");
  }
  if (to === "in_production") {
    const hubs = (await db.query<{ c: number }>(`select count(*)::int c from hub where enterprise_id = $1`, [enterpriseId])).rows[0].c;
    const acc = (await db.query<{ c: number }>(`select count(*)::int c from hub_assignment where order_id = $1 and status = 'accepted'`, [orderId])).rows[0].c;
    if (acc < hubs) throw new ApiError("CONFLICT", `Every hub must accept its part first (${acc} of ${hubs} accepted).`);
  }
  return db.transaction(async (tx) => {
    await tx.query(`update orders set status = $3 where id = $1 and enterprise_id = $2`, [orderId, enterpriseId, to]);
    await appendEvent(tx, { enterpriseId, orderId, type: "order.status_changed", payload: { from, to }, actor });
    return getOrder(tx, enterpriseId, orderId);
  });
}

/** Finds an order by its short reference (first hex characters of the id) inside one enterprise. */
export async function findOrderByRef(db: Db, enterpriseId: string, ref: string): Promise<{ id: string } | null> {
  const clean = ref.toLowerCase().replace(/[^0-9a-f]/g, "");
  if (clean.length < 4 || clean.length > 32) return null;
  const r = await db.query<{ id: string }>(`select id from orders where enterprise_id = $1 and replace(id::text,'-','') like $2 limit 2`, [enterpriseId, `${clean}%`]);
  return r.rows.length === 1 ? r.rows[0] : null;
}
