import type { Db } from "@/server/db/client";
import type { DataOrigin, ReliabilityRecord, ReliabilitySummary } from "@/contracts";
import { isoDate } from "./scope";
import { isOnTime, summarize } from "./reliability";

/**
 * One record per promised order of the enterprise (status promised / in production / delivered) that has a promise.
 * The promised probability is the latest 'initial' promise (what was committed to the buyer), not a later re-promise.
 */
export async function loadReliabilityRecords(db: Db, enterpriseId: string): Promise<ReliabilityRecord[]> {
  const rows = (await db.query<{
    orderId: string; promisedPOnTime: number; promisedQty: number; deadline: string; deliveredOn: string | null; qtyDelivered: number | null;
    unitsInspected: number; defectsFound: number; dataOrigin: DataOrigin;
  }>(
    `select o.id as "orderId", p.p_on_time as "promisedPOnTime", o.qty as "promisedQty", ${isoDate("o.deadline")} as deadline,
            ${isoDate("d.delivered_on")} as "deliveredOn", d.qty_delivered as "qtyDelivered",
            coalesce((select sum((l.plan->>'sampleSize')::int) from inspection_lot l where l.order_id = o.id and l.result <> 'pending'), 0)::int as "unitsInspected",
            coalesce((select sum(f.count) from defect_finding f join inspection_lot l on l.id = f.lot_id where l.order_id = o.id and l.result <> 'pending'), 0)::int as "defectsFound",
            o.data_origin as "dataOrigin"
       from orders o
       join lateral (select p_on_time from promise_snapshot s where s.order_id = o.id and s.kind = 'initial' order by s.created_at desc limit 1) p on true
       left join delivery d on d.order_id = o.id
      where o.enterprise_id = $1 and o.status in ('promised','in_production','delivered')
      order by o.deadline`, [enterpriseId])).rows;
  return rows.map((r) => ({ ...r, onTime: isOnTime(r) }));
}

export async function reliabilityFor(db: Db, enterpriseId: string): Promise<{ records: ReliabilityRecord[]; summary: ReliabilitySummary }> {
  const records = await loadReliabilityRecords(db, enterpriseId);
  return { records, summary: summarize(records) };
}
