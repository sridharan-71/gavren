import { describe, it, expect, afterAll } from "vitest";
import { createTestDb } from "@/server/db/testing";
import { ensureDemoData, isDemoMode } from "./demo";

describe("public demo mode", async () => {
  const db = await createTestDb();
  afterAll(() => db.close());

  it("is off unless DEMO_MODE=1", () => {
    const before = process.env.DEMO_MODE;
    delete process.env.DEMO_MODE; expect(isDemoMode()).toBe(false);
    process.env.DEMO_MODE = "1"; expect(isDemoMode()).toBe(true);
    if (before === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = before;
  });

  it("creates the synthetic demo once, even when several requests arrive together", async () => {
    const [a, b] = await Promise.all([ensureDemoData(db), ensureDemoData(db)]);
    expect(a).toEqual(b);
    expect(a.email).toBe("demo@gavren.local");
    const counts = (await db.query<{ e: number; o: number; l: number }>(
      `select (select count(*) from enterprise)::int e, (select count(*) from orders)::int o, (select count(*) from inspection_lot)::int l`)).rows[0];
    expect(counts.e).toBe(1);
    expect(counts.o).toBeGreaterThanOrEqual(6);
    expect(counts.l).toBeGreaterThan(0);
    const origin = (await db.query<{ data_origin: string }>(`select data_origin from enterprise`)).rows[0].data_origin;
    expect(origin).toBe("synthetic");
    expect(await ensureDemoData(db)).toEqual(a); // later calls add nothing
    expect((await db.query<{ c: number }>(`select count(*)::int c from orders`)).rows[0].c).toBe(counts.o);
  }, 60000);
});

describe("demo data ordering", async () => {
  const db = await createTestDb();
  afterAll(() => db.close());
  it("gives the re-promise a later timestamp than the first promise, even though the demo is created in one transaction", async () => {
    await ensureDemoData(db);
    const rows = (await db.query<{ kind: string; t: string }>(
      `select p.kind, p.created_at::text t from promise_snapshot p join orders o on o.id = p.order_id
        where o.status = 'in_production' order by p.created_at`)).rows;
    expect(rows.map((r) => r.kind)).toEqual(["initial", "repromise"]);
    expect(rows[1].t > rows[0].t).toBe(true);
  }, 60000);
});
