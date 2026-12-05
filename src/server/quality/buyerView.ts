import { safeQty } from "@/lib/display";
// Builds the ONLY data a buyer receives. Every field is picked explicitly; nothing is spread from a database row.
// Never included: costs, prices, wages, artisan/coordinator names or phones, internal notes, inspector labels,
// defect notes, other buyers or orders, enterprise ids.
import type { Db } from "@/server/db/client";
import type { BuyerOrderView, DataOrigin, LotResult } from "@/contracts";
import { isoDate, isoTs } from "./scope";
import { resolveShareLink } from "./shareLinks";

const HUB_INDEX: Record<string, number> = { A: 0, B: 1, C: 2 };

export async function buildBuyerView(db: Db, token: string, now = new Date()): Promise<BuyerOrderView | null> {
  const orderId = await resolveShareLink(db, token, now);
  if (!orderId) return null;

  const o = (await db.query<{ enterpriseId: string; supplierName: string; product: string; qty: number; deadline: string; dataOrigin: DataOrigin; status: string }>(
    `select o.enterprise_id as "enterpriseId", e.name as "supplierName", o.product, o.qty, ${isoDate("o.deadline")} as deadline, o.data_origin as "dataOrigin", o.status
       from orders o join enterprise e on e.id = o.enterprise_id where o.id = $1`, [orderId])).rows[0];
  if (!o || o.status === "cancelled") return null;

  const snap = (await db.query<{ pOnTime: number; safeQty: number; p50: string | null; p80: string | null; updatedAt: string; reason: string | null; inputs: unknown }>(
    `select p_on_time as "pOnTime", q_safe as "safeQty", ${isoDate("p50")} as p50, ${isoDate("p80")} as p80, ${isoTs("created_at")} as "updatedAt", reason, inputs
       from promise_snapshot where order_id = $1 order by created_at desc limit 1`, [orderId])).rows[0];

  const packed = (await db.query<{ s: number }>(`select coalesce(sum(packed),0)::int s from pack_log where order_id = $1`, [orderId])).rows[0].s;
  const asOf = (await db.query<{ d: string | null }>(
    `select ${isoDate("max(d)")} as d from (select max(log_date) d from stage_log where order_id = $1 union all select max(log_date) from pack_log where order_id = $1) x`, [orderId])).rows[0].d;

  // Hubs on this order: assignments that were not declined; otherwise hubs that logged work.
  const hubs = (await db.query<{ id: string; code: string; name: string; component: string }>(
    `select h.id, h.code, h.name, h.component from hub h
      where h.enterprise_id = $2
        and (h.id in (select hub_id from hub_assignment where order_id = $1 and status <> 'declined')
             or h.code in (select hub_code from stage_log where order_id = $1))
      order by h.code`, [orderId, o.enterpriseId])).rows;
  const stageSums = (await db.query<{ hubCode: string; stage: number; good: number }>(
    `select hub_code as "hubCode", stage_index as stage, coalesce(sum(done - rejected),0)::int as good from stage_log where order_id = $1 group by hub_code, stage_index`, [orderId])).rows;
  const inputs = snap?.inputs as { hubs?: { stages?: unknown[] }[] } | undefined;
  const byHub = hubs.map((h) => {
    const rows = stageSums.filter((s) => s.hubCode === h.code);
    // Good pieces made = done minus rejected at the hub's last stage (from the promise inputs; else the last logged stage).
    const stagesInPlan = inputs?.hubs?.[HUB_INDEX[h.code]]?.stages?.length;
    const last = stagesInPlan ? stagesInPlan - 1 : rows.reduce((m, r) => Math.max(m, r.stage), -1);
    return { name: h.name, component: h.component, madeGood: rows.find((r) => r.stage === last)?.good ?? 0 };
  });

  const lots = (await db.query<{ id: string; hubName: string; plan: { lotSize: number; sampleSize: number }; result: LotResult; inspectedAt: string | null }>(
    `select l.id, h.name as "hubName", l.plan, l.result, ${isoTs("l.inspected_at")} as "inspectedAt"
       from inspection_lot l join hub h on h.id = l.hub_id where l.order_id = $1 and l.result <> 'pending' order by l.inspected_at desc nulls last, l.id`, [orderId])).rows;
  // Buyers see photos by position (1, 2, 3…) within their link, never by database id.
  const photos = (await buyerPhotoList(db, orderId)).map((p, i) => ({ ...p, n: i + 1 }));

  return {
    supplierName: o.supplierName,
    product: o.product,
    qty: o.qty,
    deadline: o.deadline,
    promise: snap ? { pOnTime: snap.pOnTime, safeQty: safeQty(snap.safeQty), p50: snap.p50, p80: snap.p80, updatedAt: snap.updatedAt } : null,
    latestReason: snap?.reason ?? null,
    progress: { packed, byHub, asOf },
    inspections: lots.map((l) => ({
      hubName: l.hubName, lotSize: l.plan.lotSize, sampleSize: l.plan.sampleSize, result: l.result, inspectedAt: l.inspectedAt,
      photoUrls: photos.filter((p) => p.lotId === l.id).map((p) => `/api/b/${token}/photos/${p.n}`),
    })),
    dataOrigin: o.dataOrigin,
  };
}

/** Photos a buyer may see for an order, in a fixed order. Position n (1-based) is the public photo number. */
export async function buyerPhotoList(db: Db, orderId: string): Promise<{ id: string; lotId: string }[]> {
  return (await db.query<{ id: string; lotId: string }>(
    `select p.id, p.lot_id as "lotId" from inspection_photo p join inspection_lot l on l.id = p.lot_id
      where l.order_id = $1 and l.result <> 'pending'
      order by l.inspected_at desc nulls last, l.id, p.created_at, p.id`, [orderId])).rows;
}
