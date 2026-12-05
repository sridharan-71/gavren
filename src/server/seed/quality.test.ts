import { describe, it, expect, afterAll } from "vitest";
import { createTestDb, seedTestEnterprise } from "@/server/db/testing";
import { seedQuality, seedUuid } from "./quality";
import type { CoreSeedIds } from "./types";
import { insertOrder, insertPromise, insertLogs, insertAssignment } from "@/server/quality/testHelpers";
import { reliabilityFor } from "@/server/quality/reliabilityRepo";
import { buildBuyerView } from "@/server/quality/buyerView";
import { listInspections } from "@/server/quality/inspections";

const dbP = createTestDb();
afterAll(async () => (await dbP).close());

/** Simulates the core seed: live order with logs + 6 finished orders with initial promises. */
async function coreSeed(name: string): Promise<CoreSeedIds> {
  const db = await dbP;
  const e = await seedTestEnterprise(db, name);
  const liveOrderId = await insertOrder(db, e.enterpriseId, { qty: 600, status: "in_production" });
  await insertPromise(db, liveOrderId, { pOnTime: 0.82 });
  await insertLogs(db, liveOrderId);
  for (const c of ["A", "B", "C"] as const) await insertAssignment(db, liveOrderId, e.hubs[c]);
  const closedOrderIds: string[] = [];
  const probs = [0.95, 0.9, 0.8, 0.75, 0.6, 0.92];
  for (const [i, p] of probs.entries()) {
    const id = await insertOrder(db, e.enterpriseId, { qty: 200 + i * 150, start: "2026-08-01", deadline: `2026-0${8 + Math.floor(i / 3)}-2${i % 3}`, status: "in_production" });
    await insertPromise(db, id, { pOnTime: p });
    closedOrderIds.push(id);
  }
  return { enterpriseId: e.enterpriseId, hubs: e.hubs, liveOrderId, closedOrderIds };
}

const counts = async (enterpriseId: string) => {
  const db = await dbP;
  const q = async (sql: string) => (await db.query<{ c: number }>(sql, [enterpriseId])).rows[0].c;
  return {
    spec: await q(`select count(*)::int c from spec_item s join orders o on o.id = s.order_id where o.enterprise_id = $1`),
    lots: await q(`select count(*)::int c from inspection_lot l join orders o on o.id = l.order_id where o.enterprise_id = $1`),
    findings: await q(`select count(*)::int c from defect_finding f join inspection_lot l on l.id = f.lot_id join orders o on o.id = l.order_id where o.enterprise_id = $1`),
    deliveries: await q(`select count(*)::int c from delivery d join orders o on o.id = d.order_id where o.enterprise_id = $1`),
    links: await q(`select count(*)::int c from share_link s join orders o on o.id = s.order_id where o.enterprise_id = $1`),
    events: await q(`select count(*)::int c from event_log where enterprise_id = $1`),
  };
};

describe("seedQuality", () => {
  it("seeds lots, deliveries and a link, and is idempotent", async () => {
    const db = await dbP;
    const ids = await coreSeed("Seed enterprise");
    const first = await seedQuality(db, ids);
    expect(first).toMatchObject({ lots: 8, deliveries: 6, createdShareLink: true });
    expect(first.shareToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const c1 = await counts(ids.enterpriseId);
    expect(c1).toMatchObject({ spec: 7 * 9, lots: 8, deliveries: 6, links: 1 });

    const second = await seedQuality(db, ids);
    expect(second).toMatchObject({ lots: 0, deliveries: 0, createdShareLink: false, shareToken: first.shareToken });
    expect(await counts(ids.enterpriseId)).toEqual(c1);

    // Live order: one accepted, one rejected lot.
    const lots = await listInspections(db, ids.enterpriseId, ids.liveOrderId);
    expect(lots.map((l) => `${l.hubCode}:${l.result}`).sort()).toEqual(["A:accepted", "B:rejected"]);
    expect(lots.every((l) => l.dataOrigin === "synthetic")).toBe(true);

    // Reliability: ≥5 closed, some late/short, Brier present, synthetic flag.
    const { records, summary } = await reliabilityFor(db, ids.enterpriseId);
    expect(summary.closed).toBe(6);
    expect(summary.brier).not.toBeNull();
    expect(summary.synthetic).toBe(true);
    expect(records.filter((r) => r.onTime === false).length).toBeGreaterThanOrEqual(2);
    expect((await db.query<{ c: number }>(`select count(*)::int c from orders where id = any($1::uuid[]) and status = 'delivered'`, [ids.closedOrderIds])).rows[0].c).toBe(6);

    // Buyer link works.
    const view = await buildBuyerView(db, first.shareToken);
    expect(view?.inspections).toHaveLength(2);
  });

  it("keeps seeds of two enterprises apart and honours DEMO_SHARE_TOKEN", async () => {
    const db = await dbP;
    const token = "demo_" + "x".repeat(40);
    process.env.DEMO_SHARE_TOKEN = token;
    try {
      const ids = await coreSeed("Second seed enterprise");
      const r = await seedQuality(db, ids);
      expect(r.shareToken).toBe(token);
      expect((await seedQuality(db, ids)).shareToken).toBe(token);
      expect(seedUuid(ids.enterpriseId, "x")).not.toBe(seedUuid("other", "x"));
      expect(seedUuid("a")).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    } finally { delete process.env.DEMO_SHARE_TOKEN; }
  });
});
