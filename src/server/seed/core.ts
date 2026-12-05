// SYNTHETIC demo seed for core operations. Every record is labelled data_origin = 'synthetic'.
// Idempotent: running it again finds the same enterprise and records (fixed request ids) and adds nothing.
import type { Db } from "@/server/db/client";
import { hashPassword, verifyPassword } from "@/server/auth/session";
import { demoInput, demoMeta } from "@/engine/scenario";
import { generateDemoLog } from "@/engine/repromise";
import type { CoreSeedIds } from "./types";
import { deriveUuid, type Actor } from "@/server/core/util";
import { createOrder, updateOrderStatus } from "@/server/core/orders";
import { computePromise } from "@/server/core/promises";
import { decideAssignment, proposeAssignments, listAssignments } from "@/server/core/assignments";
import { postLogs } from "@/server/core/logs";
import { orderInput } from "@/server/core/config";
import { fromDayLogs } from "@/server/core/toDayLogs";

export const DEMO_ENTERPRISE = "Demo craft enterprise (synthetic)";
const SEED: Actor = { label: "Demo seed", source: "seed" };
const id = (salt: string) => deriveUuid("gavren-core-seed-v1", salt);

/** Older, finished orders. Quantities were chosen so the engine's initial promises spread from about 0.5 to 0.98. */
const CLOSED: { buyer: string; qty: number; start: string; deadline: string; threshold: number }[] = [
  { buyer: "Coastal Hotels gifting desk (synthetic)", qty: 1270, start: "2026-06-01", deadline: "2026-07-11", threshold: 0.8 },
  { buyer: "Lotus Office Supplies (synthetic)", qty: 1250, start: "2026-06-22", deadline: "2026-08-01", threshold: 0.8 },
  { buyer: "Meadow Wedding Planners (synthetic)", qty: 1240, start: "2026-07-13", deadline: "2026-08-22", threshold: 0.8 },
  { buyer: "Harbor Tech employee gifts (synthetic)", qty: 1220, start: "2026-08-03", deadline: "2026-09-12", threshold: 0.8 },
  { buyer: "Riverbend School alumni (synthetic)", qty: 1210, start: "2026-08-24", deadline: "2026-10-03", threshold: 0.8 },
  { buyer: "Sunrise Retail Diwali (synthetic)", qty: 1190, start: "2026-09-14", deadline: "2026-10-24", threshold: 0.8 },
  { buyer: "Hilltop Co-op store (synthetic)", qty: 1170, start: "2026-10-05", deadline: "2026-11-14", threshold: 0.8 },
  { buyer: "Northwind Corporate Gifts, trial order (synthetic)", qty: 1140, start: "2026-10-19", deadline: "2026-11-28", threshold: 0.8 },
];

/** Coordinator numbers use the +1 555-0100…0199 range, which is reserved for fiction. Replace them on the Hubs page. */
const COORDS: { code: "A" | "B" | "C"; phone: string; label: string }[] = [
  { code: "A", phone: "+15555550101", label: "Hub A coordinator (synthetic)" },
  { code: "B", phone: "+15555550102", label: "Hub B coordinator (synthetic)" },
  { code: "C", phone: "+15555550103", label: "Hub C coordinator (synthetic)" },
];

export async function seedCore(db: Db, opts: { demoEmail: string; demoPassword: string }): Promise<CoreSeedIds> {
  const email = opts.demoEmail.trim().toLowerCase();
  if (!email || opts.demoPassword.length < 8) throw new Error("Demo email and a password of 8+ characters are required.");

  // ---- enterprise, user, hubs, setup, coordinators
  let ent = (await db.query<{ id: string }>(`select id from enterprise where name = $1 and data_origin = 'synthetic' order by created_at limit 1`, [DEMO_ENTERPRISE])).rows[0];
  if (!ent) ent = (await db.query<{ id: string }>(`insert into enterprise(name, data_origin) values ($1,'synthetic') returning id`, [DEMO_ENTERPRISE])).rows[0];
  const enterpriseId = ent.id;

  const user = (await db.query<{ id: string; enterprise_id: string; password_hash: string }>(`select id, enterprise_id, password_hash from staff_user where lower(email) = $1`, [email])).rows[0];
  if (!user) await db.query(`insert into staff_user(enterprise_id, email, password_hash) values ($1,$2,$3)`, [enterpriseId, email, await hashPassword(opts.demoPassword)]);
  else if (user.enterprise_id !== enterpriseId) throw new Error("The demo email already belongs to another enterprise.");
  else if (!(await verifyPassword(opts.demoPassword, user.password_hash))) await db.query(`update staff_user set password_hash = $2 where id = $1`, [user.id, await hashPassword(opts.demoPassword)]);

  const hubs = { A: "", B: "", C: "" } as Record<"A" | "B" | "C", string>;
  for (const [i, code] of (["A", "B", "C"] as const).entries()) {
    const h = demoInput.hubs[i];
    const r = await db.query<{ id: string }>(
      `insert into hub(enterprise_id, code, name, component, data_origin) values ($1,$2,$3,$4,'synthetic')
       on conflict (enterprise_id, code) do update set name = hub.name returning id`, [enterpriseId, code, h.name, h.component]);
    hubs[code] = r.rows[0].id;
  }
  await db.query(`insert into engine_config(enterprise_id, input, meta) values ($1,$2::jsonb,$3::jsonb) on conflict (enterprise_id) do nothing`,
    [enterpriseId, JSON.stringify(demoInput), JSON.stringify(demoMeta)]);
  for (const c of COORDS)
    await db.query(`insert into coordinator(enterprise_id, hub_id, phone_e164, label) values ($1,$2,$3,$4) on conflict (phone_e164) do nothing`,
      [enterpriseId, hubs[c.code], c.phone, c.label]);

  // ---- older delivered orders, each with a real engine promise
  const closedOrderIds: string[] = [];
  for (const [k, c] of CLOSED.entries()) {
    const orderId = await ensureOrder(db, enterpriseId, `closed-${k}`, { buyerName: c.buyer, product: "Gift kit v1: bowl + coaster set + diya pair", qty: c.qty, start: c.start, deadline: c.deadline, threshold: c.threshold });
    closedOrderIds.push(orderId);
    const st = await status(db, orderId);
    if (st === "draft") {
      await computePromise(db, enterpriseId, orderId, { kind: "initial", clientEventId: id(`closed-${k}-promise`), levers: [] }, SEED);
      await updateOrderStatus(db, enterpriseId, orderId, "promised", SEED);
    }
    if ((await status(db, orderId)) === "promised") {
      await allAccept(db, enterpriseId, orderId, c.qty, `closed-${k}`, hubs);
    }
    if ((await status(db, orderId)) === "in_production") await updateOrderStatus(db, enterpriseId, orderId, "delivered", SEED);
    // back-date the records so lists read in a believable order
    await db.query(`update orders set created_at = ($2::date - 10)::timestamptz where id = $1`, [orderId, c.start]);
    await db.query(`update promise_snapshot set created_at = ($2::date - 9)::timestamptz where order_id = $1`, [orderId, c.start]);
    await db.query(`update hub_assignment set created_at = ($2::date - 8)::timestamptz, decided_at = ($2::date - 7)::timestamptz where order_id = $1`, [orderId, c.start]);
    await db.query(`update event_log set created_at = ($2::date - 8)::timestamptz where order_id = $1`, [orderId, c.start]);
  }

  // ---- the live demo order: in production, one hub declined then re-asked, 5 days of logs, re-promise
  const live = { buyerName: "Northwind Corporate Gifts (synthetic)", product: "Gift kit v1: bowl + coaster set + diya pair", qty: 1350, start: demoInput.start, deadline: demoInput.deadline, threshold: demoInput.threshold }; // sized so the initial promise clears the 80% bar
  const liveOrderId = await ensureOrder(db, enterpriseId, "live", live);
  if ((await status(db, liveOrderId)) === "draft") {
    await computePromise(db, enterpriseId, liveOrderId, { kind: "initial", clientEventId: id("live-promise"), levers: [] }, SEED);
    await updateOrderStatus(db, enterpriseId, liveOrderId, "promised", SEED);
  }
  if ((await status(db, liveOrderId)) === "promised") {
    await proposeAssignments(db, enterpriseId, liveOrderId, { items: (["A", "B", "C"] as const).map((c) => ({ hubId: hubs[c], qty: live.qty })), clientEventId: id("live-assign") }, SEED);
    const as = await listAssignments(db, enterpriseId, liveOrderId);
    const byCode = (c: string) => as.find((a) => a.hubCode === c)!;
    if (byCode("A").status === "proposed") await decideAssignment(db, enterpriseId, byCode("A").id, { status: "accepted", reason: null, source: "seed" }, { label: "Hub A coordinator (synthetic)", source: "seed" });
    if (byCode("B").status === "proposed") await decideAssignment(db, enterpriseId, byCode("B").id, { status: "declined", reason: "Weavers are finishing a temple festival order this week (synthetic)", source: "seed" }, { label: "Hub B coordinator (synthetic)", source: "seed" });
    await proposeAssignments(db, enterpriseId, liveOrderId, { items: [{ hubId: hubs.B, qty: live.qty }], clientEventId: id("live-reassign-b") }, SEED);
    const as2 = await listAssignments(db, enterpriseId, liveOrderId);
    for (const c of ["B", "C"]) {
      const a = as2.find((x) => x.hubCode === c)!;
      if (a.status === "proposed") await decideAssignment(db, enterpriseId, a.id, { status: "accepted", reason: null, source: "seed" }, { label: `Hub ${c} coordinator (synthetic)`, source: "seed" });
    }
  }
  const logged = (await db.query<{ c: number }>(`select count(*)::int c from pack_log where order_id = $1`, [liveOrderId])).rows[0].c;
  if (logged === 0 && (await status(db, liveOrderId)) === "in_production") {
    const base = orderInput(demoInput, live);
    const days = generateDemoLog(base, 5); // SYNTHETIC: Hub B weaving slower than planned
    const rows = fromDayLogs(days);
    for (const d of days) {
      await postLogs(db, enterpriseId, liveOrderId, {
        stages: rows.stages.filter((s) => s.date === d.date).map((s) => ({ ...s, source: "seed", clientEventId: id(`live-log-${s.date}-${s.hubCode}-${s.stageIndex}`) })),
        pack: { date: d.date, packed: d.packed, source: "seed", clientEventId: id(`live-pack-${d.date}`) },
      }, SEED);
    }
    await computePromise(db, enterpriseId, liveOrderId, { kind: "repromise", clientEventId: id("live-repromise"), levers: [] }, SEED);
  }
  return { enterpriseId, hubs, liveOrderId, closedOrderIds };
}

async function ensureOrder(db: Db, enterpriseId: string, salt: string, o: { buyerName: string; product: string; qty: number; start: string; deadline: string; threshold: number }): Promise<string> {
  const { order } = await createOrder(db, enterpriseId, { ...o, clientEventId: id(`order-${salt}`) }, SEED);
  return order.id;
}

const status = async (db: Db, orderId: string) => (await db.query<{ status: string }>(`select status from orders where id = $1`, [orderId])).rows[0].status;

async function allAccept(db: Db, enterpriseId: string, orderId: string, qty: number, salt: string, hubs: Record<"A" | "B" | "C", string>) {
  await proposeAssignments(db, enterpriseId, orderId, { items: (["A", "B", "C"] as const).map((c) => ({ hubId: hubs[c], qty })), clientEventId: id(`${salt}-assign`) }, SEED);
  for (const a of await listAssignments(db, enterpriseId, orderId))
    if (a.status === "proposed") await decideAssignment(db, enterpriseId, a.id, { status: "accepted", reason: null, source: "seed" }, { label: `Hub ${a.hubCode} coordinator (synthetic)`, source: "seed" });
}


