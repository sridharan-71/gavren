import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { createTestDb } from "@/server/db/testing";
import { checkLogin } from "@/server/core/auth";
import { seedCore } from "./core";

let db: Db;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db.close(); });

const count = async (table: string) => (await db.query<{ c: number }>(`select count(*)::int c from ${table}`)).rows[0].c;

describe("seedCore", () => {
  it("builds the synthetic demo and is idempotent", async () => {
    const opts = { demoEmail: "Demo@Gavren.local", demoPassword: "gavren-demo" };
    const a = await seedCore(db, opts);
    const before = Object.fromEntries(await Promise.all(["enterprise", "staff_user", "hub", "orders", "promise_snapshot", "hub_assignment", "stage_log", "pack_log", "event_log", "coordinator"].map(async (t) => [t, await count(t)])));
    const b = await seedCore(db, opts);
    const after = Object.fromEntries(await Promise.all(Object.keys(before).map(async (t) => [t, await count(t)])));
    expect(b).toEqual(a);
    expect(after).toEqual(before);

    expect(before.enterprise).toBe(1);
    expect(a.closedOrderIds.length).toBeGreaterThanOrEqual(6);
    expect(a.closedOrderIds.length).toBeLessThanOrEqual(10);
    expect(await checkLogin(db, "demo@gavren.local", "gavren-demo")).not.toBeNull();

    // everything is labelled synthetic
    const origins = (await db.query<{ data_origin: string }>(`select distinct data_origin from orders union select distinct data_origin from hub union select data_origin from enterprise`)).rows;
    expect(origins.map((o) => o.data_origin)).toEqual(["synthetic"]);

    // live order: in production, one hub declined then accepted, 5 days of logs, initial + re-promise
    const live = (await db.query<{ status: string }>(`select status from orders where id = $1`, [a.liveOrderId])).rows[0];
    expect(live.status).toBe("in_production");
    const as = (await db.query<{ status: string }>(`select status from hub_assignment where order_id = $1`, [a.liveOrderId])).rows;
    expect(as.map((x) => x.status)).toEqual(["accepted", "accepted", "accepted"]);
    const declines = (await db.query<{ c: number }>(`select count(*)::int c from event_log where order_id = $1 and type = 'assignment.declined'`, [a.liveOrderId])).rows[0].c;
    expect(declines).toBe(1);
    expect((await db.query<{ c: number }>(`select count(distinct log_date)::int c from stage_log where order_id = $1`, [a.liveOrderId])).rows[0].c).toBe(5);
    const kinds = (await db.query<{ kind: string; reason: string }>(`select kind, reason from promise_snapshot where order_id = $1 order by created_at`, [a.liveOrderId])).rows;
    expect(kinds.map((k) => k.kind)).toEqual(["initial", "repromise"]);
    expect(kinds[1].reason).toMatch(/Re-promise from 5 logged working days/);

    // closed orders: delivered, one initial promise each, on-time chances spread across 0.5–0.99
    const closed = (await db.query<{ status: string; p: number }>(
      `select o.status, p.p_on_time as p from orders o join promise_snapshot p on p.order_id = o.id where o.id = any($1::uuid[])`, [a.closedOrderIds])).rows;
    expect(closed).toHaveLength(a.closedOrderIds.length);
    expect(closed.every((c) => c.status === "delivered")).toBe(true);
    const ps = closed.map((c) => Number(c.p));
    expect(Math.min(...ps)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...ps)).toBeLessThanOrEqual(0.99);
    expect(Math.max(...ps) - Math.min(...ps)).toBeGreaterThan(0.3);
  });
});
