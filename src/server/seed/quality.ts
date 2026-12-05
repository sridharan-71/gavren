// Quality seed (synthetic demo data). Runs after the core seed and is safe to run again (idempotent).
// Creates: spec items + two inspected lots on the live order (one accepted, one rejected); deliveries
// (some late or short) and an accepted lot for each closed order; one active buyer share link.
// No people's names: inspector labels are generic. Everything is data_origin = 'synthetic'.
import { createHash } from "node:crypto";
import type { Db } from "@/server/db/client";
import type { CoreSeedIds } from "./types";
import { planInspection, judgeLot } from "@/server/quality/aql";
import { newToken, TOKEN_RE } from "@/server/quality/shareLinks";
import type { DefectCounts } from "@/server/quality/types";

/** Stable UUID (v4 layout) from a key, so re-running the seed hits the same unique client_event_id. */
export function seedUuid(...parts: string[]): string {
  const h = createHash("sha256").update(parts.join("|")).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// Generic spec items that fit any hand-made component. Severities follow the usual meaning:
// critical = unsafe or unusable, major = likely to fail the buyer's use, minor = cosmetic.
const SPEC_TEMPLATE = [
  { key: "crack", label: "Crack, break or sharp edge", severity: "critical", description: "Any crack through the piece, a break, or an edge that can cut. (Synthetic demo spec.)" },
  { key: "size", label: "Size outside agreed tolerance", severity: "major", description: "Measured size outside the tolerance agreed with the buyer. (Synthetic demo spec.)" },
  { key: "finish", label: "Finish or colour variation", severity: "minor", description: "Visible unevenness in polish, weave or colour. (Synthetic demo spec.)" },
] as const;

// Closed-order outcomes, cycled by index: days after the deadline and share of qty delivered.
const OUTCOMES = [
  { lateDays: -2, share: 1, rejects: 0 },
  { lateDays: 3, share: 1, rejects: 2 },    // late
  { lateDays: 0, share: 1, rejects: 0 },
  { lateDays: -1, share: 0.9, rejects: 1 }, // short
  { lateDays: -4, share: 1, rejects: 0 },
  { lateDays: 1, share: 1, rejects: 0 },    // late
] as const;

export interface QualitySeedResult { shareToken: string; specItems: number; lots: number; deliveries: number; createdShareLink: boolean }

async function ensureSpecItems(db: Db, orderId: string, hubs: Record<"A" | "B" | "C", string>) {
  const out: Record<string, Record<string, string>> = {};
  for (const code of ["A", "B", "C"] as const) {
    out[code] = {};
    for (const s of SPEC_TEMPLATE) {
      const found = (await db.query<{ id: string }>(`select id from spec_item where order_id = $1 and hub_id = $2 and label = $3`, [orderId, hubs[code], s.label])).rows[0];
      out[code][s.key] = found?.id ?? (await db.query<{ id: string }>(
        `insert into spec_item(order_id, hub_id, label, severity, description) values ($1,$2,$3,$4,$5) returning id`,
        [orderId, hubs[code], s.label, s.severity, s.description])).rows[0].id;
    }
  }
  return out;
}

async function ensureLot(db: Db, ids: CoreSeedIds, orderId: string, hubCode: "A" | "B" | "C", lotSize: number, findings: { specItemId: string; severity: keyof DefectCounts; count: number }[], inspectedAt: string, key: string) {
  const cid = seedUuid(ids.enterpriseId, "quality-lot", key);
  if ((await db.query(`select 1 from inspection_lot where client_event_id = $1`, [cid])).rows.length) return false;
  const plan = planInspection(Math.min(Math.max(lotSize, 2), 35000), { major: 2.5, minor: 4.0 });
  const counts: DefectCounts = { critical: 0, major: 0, minor: 0 };
  for (const f of findings) counts[f.severity] += f.count;
  const j = judgeLot(plan, counts);
  await db.transaction(async (tx) => {
    const lot = (await tx.query<{ id: string }>(
      `insert into inspection_lot(order_id, hub_id, plan, result, inspected_at, inspector_label, data_origin, client_event_id)
       values ($1,$2,$3::jsonb,$4,$5,$6,'synthetic',$7) returning id`,
      [orderId, ids.hubs[hubCode], JSON.stringify({ ...plan, judgement: { reasons: j.reasons } }), j.result, inspectedAt, `Hub ${hubCode} quality check (synthetic)`, cid])).rows[0];
    for (const f of findings) await tx.query(`insert into defect_finding(lot_id, spec_item_id, count) values ($1,$2,$3)`, [lot.id, f.specItemId, f.count]);
    await tx.query(`insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,'inspection.recorded',$3::jsonb,'seed','seed')`,
      [ids.enterpriseId, orderId, JSON.stringify({ lotId: lot.id, hubCode, lotSize: plan.lotSize, sampleSize: plan.sampleSize, result: j.result, counts })]);
  });
  return true;
}

/** Seeds quality, delivery and buyer-link demo data on top of the core seed. Idempotent. */
export async function seedQuality(db: Db, ids: CoreSeedIds, now = new Date()): Promise<QualitySeedResult> {
  let lots = 0, deliveries = 0;
  const day = (iso: string, add: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + add); return d.toISOString().slice(0, 10); };

  // Live order: spec items + one accepted lot (Hub A) and one rejected lot (Hub B).
  const live = (await db.query<{ qty: number }>(`select qty from orders where id = $1 and enterprise_id = $2`, [ids.liveOrderId, ids.enterpriseId])).rows[0];
  if (!live) throw new Error("seedQuality: live order not found for this enterprise");
  const spec = await ensureSpecItems(db, ids.liveOrderId, ids.hubs);
  const lotA = Math.max(2, Math.round(live.qty / 2));
  // Hub A lot accepted: major and minor counts below the plan's accept numbers.
  const planA = planInspection(Math.min(lotA, 35000), { major: 2.5, minor: 4.0 });
  if (await ensureLot(db, ids, ids.liveOrderId, "A", lotA, [
    { specItemId: spec.A.size, severity: "major", count: Math.min(1, planA.accept.major) },
    { specItemId: spec.A.finish, severity: "minor", count: Math.min(2, planA.accept.minor) },
  ], new Date(now.getTime() - 2 * 86400_000).toISOString(), "live-A")) lots++;
  // Hub B lot rejected: one critical defect (zero tolerance).
  if (await ensureLot(db, ids, ids.liveOrderId, "B", lotA, [
    { specItemId: spec.B.crack, severity: "critical", count: 1 },
    { specItemId: spec.B.finish, severity: "minor", count: 1 },
  ], new Date(now.getTime() - 1 * 86400_000).toISOString(), "live-B")) lots++;

  // Closed orders: delivery (some late/short), one accepted lot each, order marked delivered.
  for (const [i, orderId] of ids.closedOrderIds.entries()) {
    const o = (await db.query<{ qty: number; deadline: string; status: string }>(
      `select qty, to_char(deadline,'YYYY-MM-DD') as deadline, status from orders where id = $1 and enterprise_id = $2`, [orderId, ids.enterpriseId])).rows[0];
    if (!o) continue;
    const out = OUTCOMES[i % OUTCOMES.length];
    const qtyDelivered = Math.floor(o.qty * out.share);
    const ins = await db.query(
      `insert into delivery(order_id, delivered_on, qty_delivered, buyer_rejects, data_origin) values ($1,$2,$3,$4,'synthetic') on conflict (order_id) do nothing returning order_id`,
      [orderId, day(o.deadline, out.lateDays), qtyDelivered, Math.min(out.rejects, qtyDelivered)]);
    if (ins.rows.length) deliveries++;
    if (o.status !== "delivered" && o.status !== "cancelled") await db.query(`update orders set status = 'delivered' where id = $1`, [orderId]);
    const cs = await ensureSpecItems(db, orderId, ids.hubs);
    const code = (["A", "B", "C"] as const)[i % 3];
    const plan = planInspection(Math.min(Math.max(o.qty, 2), 35000), { major: 2.5, minor: 4.0 });
    if (await ensureLot(db, ids, orderId, code, o.qty, [
      { specItemId: cs[code].size, severity: "major", count: i % 2 === 0 ? 0 : Math.min(1, plan.accept.major) },
      { specItemId: cs[code].finish, severity: "minor", count: Math.min(i % 3, plan.accept.minor) },
    ], `${day(o.deadline, Math.min(out.lateDays, 0) - 2)}T10:00:00.000Z`, `closed-${orderId}`)) lots++;
  }

  // One active share link for the live order.
  const envToken = process.env.DEMO_SHARE_TOKEN;
  const wanted = envToken && TOKEN_RE.test(envToken) ? envToken : null;
  const active = (await db.query<{ token: string }>(
    `select token from share_link where order_id = $1 and revoked_at is null and expires_at > $2 ${wanted ? "and token = $3" : ""} order by created_at desc limit 1`,
    wanted ? [ids.liveOrderId, now.toISOString(), wanted] : [ids.liveOrderId, now.toISOString()])).rows[0];
  let shareToken = active?.token ?? null, createdShareLink = false;
  if (!shareToken) {
    shareToken = wanted ?? newToken();
    const expires = new Date(now.getTime() + 30 * 86400_000).toISOString();
    await db.query(`insert into share_link(token, order_id, expires_at) values ($1,$2,$3)
                    on conflict (token) do update set revoked_at = null, expires_at = excluded.expires_at where share_link.order_id = excluded.order_id`, [shareToken, ids.liveOrderId, expires]);
    createdShareLink = true;
    if (!process.env.VITEST) console.log(`[seed] Buyer demo link (synthetic): /b/${shareToken}`);
  }
  const specItems = (await db.query<{ c: number }>(`select count(*)::int c from spec_item s join orders o on o.id = s.order_id where o.enterprise_id = $1`, [ids.enterpriseId])).rows[0].c;
  return { shareToken, specItems, lots, deliveries, createdShareLink };
}
