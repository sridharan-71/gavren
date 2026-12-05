import type { Db } from "@/server/db/client";
import type { Delivery, Source } from "@/contracts";
import type { NewDeliveryInput as NewDelivery } from "./types";
import { ApiError } from "@/server/http";
import { isoDate, originFor, requireOrder } from "./scope";

const SELECT = `select order_id as "orderId", ${isoDate("delivered_on")} as "deliveredOn", qty_delivered as "qtyDelivered", buyer_rejects as "buyerRejects", data_origin as "dataOrigin" from delivery`;

export async function getDelivery(db: Db, enterpriseId: string, orderId: string): Promise<Delivery | null> {
  await requireOrder(db, enterpriseId, orderId);
  return (await db.query<Delivery>(`${SELECT} where order_id = $1`, [orderId])).rows[0] ?? null;
}

/** Records (or corrects) the delivery of an order and marks the order delivered, in one transaction. */
export async function recordDelivery(db: Db, enterpriseId: string, orderId: string, input: NewDelivery, opts: { source?: Source; actorLabel?: string } = {}): Promise<Delivery> {
  return db.transaction(async (tx) => {
    const order = await requireOrder(tx, enterpriseId, orderId);
    if (order.status === "cancelled") throw new ApiError("CONFLICT", "This order is cancelled.");
    if (order.status === "draft") throw new ApiError("CONFLICT", "This order has not been promised yet.");
    const origin = originFor(order.dataOrigin);
    await tx.query(
      `insert into delivery(order_id, delivered_on, qty_delivered, buyer_rejects, data_origin) values ($1,$2,$3,$4,$5)
       on conflict (order_id) do update set delivered_on = excluded.delivered_on, qty_delivered = excluded.qty_delivered, buyer_rejects = excluded.buyer_rejects`,
      [orderId, input.deliveredOn, input.qtyDelivered, input.buyerRejects, origin]);
    await tx.query(`update orders set status = 'delivered' where id = $1 and enterprise_id = $2`, [orderId, enterpriseId]);
    await tx.query(
      `insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,'delivery.recorded',$3::jsonb,$4,$5)`,
      [enterpriseId, orderId, JSON.stringify(input), opts.actorLabel ?? "staff", opts.source ?? "web"]);
    return (await tx.query<Delivery>(`${SELECT} where order_id = $1`, [orderId])).rows[0];
  });
}
