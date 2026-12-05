// Test-only helpers: simulate core (Session A) data with plain SQL on top of seedTestEnterprise.
import type { Db } from "@/server/db/client";
import { seedTestEnterprise } from "@/server/db/testing";

export async function insertOrder(db: Db, enterpriseId: string, o: Partial<{ buyer: string; product: string; qty: number; start: string; deadline: string; status: string; origin: string }> = {}) {
  return (await db.query<{ id: string }>(
    `insert into orders(enterprise_id, buyer_name, product, qty, start_date, deadline, threshold, status, data_origin, client_event_id)
     values ($1,$2,$3,$4,$5,$6,0.8,$7,$8,gen_random_uuid()) returning id`,
    [enterpriseId, o.buyer ?? "Buyer One Pvt Ltd", o.product ?? "Gift kit", o.qty ?? 600, o.start ?? "2026-11-01", o.deadline ?? "2026-12-20", o.status ?? "in_production", o.origin ?? "synthetic"])).rows[0].id;
}

export async function insertPromise(db: Db, orderId: string, p: Partial<{ kind: string; pOnTime: number; qSafe: number; reason: string | null; createdAt: string; stages: number }> = {}) {
  const inputs = { hubs: [0, 1, 2].map(() => ({ stages: Array.from({ length: p.stages ?? 2 }, () => ({})) })) };
  await db.query(
    `insert into promise_snapshot(order_id, kind, decision, offer_label, p_on_time, q_safe, p50, p80, seed, runs, inputs, reason, client_event_id, created_at)
     values ($1,$2,'commit','As asked',$3,$4,'2026-12-15','2026-12-18',42,2000,$5::jsonb,$6,gen_random_uuid(),$7)`,
    [orderId, p.kind ?? "initial", p.pOnTime ?? 0.85, p.qSafe ?? 560, JSON.stringify(inputs), p.reason ?? null, p.createdAt ?? new Date().toISOString()]);
}

export async function insertLogs(db: Db, orderId: string) {
  const ins = `insert into stage_log(order_id, log_date, hub_code, stage_index, present, done, rejected, source, client_event_id) values ($1,$2,$3,$4,5,$5,$6,'web',gen_random_uuid())`;
  await db.query(ins, [orderId, "2026-12-01", "A", 0, 50, 2]);
  await db.query(ins, [orderId, "2026-12-01", "A", 1, 40, 1]);
  await db.query(ins, [orderId, "2026-12-02", "A", 1, 30, 0]);
  await db.query(ins, [orderId, "2026-12-02", "B", 1, 20, 5]);
  await db.query(`insert into pack_log(order_id, log_date, packed, source, client_event_id) values ($1,'2026-12-03',25,'web',gen_random_uuid())`, [orderId]);
}

export async function insertAssignment(db: Db, orderId: string, hubId: string, status = "accepted") {
  await db.query(`insert into hub_assignment(order_id, hub_id, qty, status, reason, client_event_id) values ($1,$2,600,$3,$4,gen_random_uuid())`,
    [orderId, hubId, status, status === "declined" ? "No capacity" : null]);
}

/** An enterprise with hubs, one in-production order with a promise, logs and accepted assignments A and B. */
export async function setupEnterprise(db: Db, name = "Test enterprise") {
  const ent = await seedTestEnterprise(db, name);
  const orderId = await insertOrder(db, ent.enterpriseId);
  await insertPromise(db, orderId);
  await insertLogs(db, orderId);
  await insertAssignment(db, orderId, ent.hubs.A);
  await insertAssignment(db, orderId, ent.hubs.B);
  return { ...ent, orderId };
}

export async function addSpec(db: Db, orderId: string, hubId: string, severity: "critical" | "major" | "minor", label = `${severity} item`) {
  return (await db.query<{ id: string }>(`insert into spec_item(order_id, hub_id, label, severity) values ($1,$2,$3,$4) returning id`, [orderId, hubId, label, severity])).rows[0].id;
}

export const PNG_1PX = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
