import { describe, it, expect, afterAll } from "vitest";
import { createTestDb, seedTestEnterprise } from "./testing";
import { migrate } from "./client";

const dbP = createTestDb();
afterAll(async () => (await dbP).close());

describe("database foundation", () => {
  it("applies migrations once and is idempotent", async () => {
    const db = await dbP;
    expect(await migrate(db)).toEqual([]);
  });
  it("dedupes stage logs by client_event_id and enforces rejected <= done", async () => {
    const db = await dbP;
    const { enterpriseId } = await seedTestEnterprise(db);
    const o = (await db.query<{ id: string }>(`insert into orders(enterprise_id,buyer_name,product,qty,start_date,deadline,threshold,data_origin,client_event_id)
      values ($1,'Buyer','Gift set',100,'2026-12-01','2026-12-20',0.8,'synthetic',gen_random_uuid()) returning id`, [enterpriseId])).rows[0];
    const cid = "11111111-1111-4111-8111-111111111111";
    const ins = `insert into stage_log(order_id,log_date,hub_code,stage_index,present,done,rejected,source,client_event_id)
      values ($1,'2026-12-02','A',0,5,40,2,'web',$2) on conflict (client_event_id) do nothing`;
    await db.query(ins, [o.id, cid]); await db.query(ins, [o.id, cid]);
    expect((await db.query<{ c: number }>(`select count(*)::int c from stage_log`)).rows[0].c).toBe(1);
    await expect(db.query(`insert into stage_log(order_id,log_date,hub_code,stage_index,present,done,rejected,source,client_event_id)
      values ($1,'2026-12-03','A',0,5,4,9,'web',gen_random_uuid())`, [o.id])).rejects.toThrow();
  });
  it("rolls back a failed transaction", async () => {
    const db = await dbP;
    await expect(db.transaction(async (tx) => {
      await tx.query(`insert into enterprise(name,data_origin) values ('Rollback','synthetic')`);
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect((await db.query<{ c: number }>(`select count(*)::int c from enterprise where name='Rollback'`)).rows[0].c).toBe(0);
  });
});
