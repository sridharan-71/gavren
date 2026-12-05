import { migrate, openPglite, type Db } from "./client";

/** Fresh in-memory PostgreSQL with all migrations applied. One per test file; call db.close() after. */
export async function createTestDb(): Promise<Db> {
  const db = await openPglite();
  await migrate(db);
  return db;
}

/** Inserts a throwaway enterprise with hubs A/B/C. Returns ids for tests. */
export async function seedTestEnterprise(db: Db, name = "Test enterprise") {
  const e = (await db.query<{ id: string }>(`insert into enterprise(name, data_origin) values ($1,'synthetic') returning id`, [name])).rows[0];
  const hubs: Record<"A" | "B" | "C", string> = { A: "", B: "", C: "" };
  for (const [code, comp] of [["A", "Coconut-shell bowl"], ["B", "Banana-fibre coaster set"], ["C", "Terracotta diya pair"]] as const) {
    const h = (await db.query<{ id: string }>(
      `insert into hub(enterprise_id, code, name, component, data_origin) values ($1,$2,$3,$4,'synthetic') returning id`,
      [e.id, code, `Hub ${code}`, comp])).rows[0];
    hubs[code] = h.id;
  }
  return { enterpriseId: e.id, hubs };
}
