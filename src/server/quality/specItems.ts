import type { Db } from "@/server/db/client";
import type { SpecItem } from "@/contracts";
import { requireHub, requireOrder } from "./scope";
import type { HubSummary, NewSpecItemInput as NewSpecItem, SpecItemsResponse } from "./types";

const COLS = `s.id, s.order_id as "orderId", s.hub_id as "hubId", s.label, s.severity, s.description`;

export async function listHubs(db: Db, enterpriseId: string): Promise<HubSummary[]> {
  return (await db.query<HubSummary>(`select id, code, name, component from hub where enterprise_id = $1 order by code`, [enterpriseId])).rows;
}

export async function listSpecItems(db: Db, enterpriseId: string, orderId: string): Promise<SpecItemsResponse> {
  await requireOrder(db, enterpriseId, orderId);
  const items = (await db.query<SpecItem>(
    `select ${COLS} from spec_item s join orders o on o.id = s.order_id
      where s.order_id = $1 and o.enterprise_id = $2
      order by s.hub_id, case s.severity when 'critical' then 0 when 'major' then 1 else 2 end, s.created_at`, [orderId, enterpriseId])).rows;
  return { items, hubs: await listHubs(db, enterpriseId) };
}

export async function createSpecItem(db: Db, enterpriseId: string, orderId: string, input: NewSpecItem): Promise<SpecItem> {
  await requireOrder(db, enterpriseId, orderId);
  await requireHub(db, enterpriseId, input.hubId);
  const r = await db.query<SpecItem>(
    `insert into spec_item(order_id, hub_id, label, severity, description) values ($1,$2,$3,$4,$5)
     returning id, order_id as "orderId", hub_id as "hubId", label, severity, description`,
    [orderId, input.hubId, input.label, input.severity, input.description ?? null]);
  return r.rows[0];
}
