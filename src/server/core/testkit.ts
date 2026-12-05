// Test helpers (real in-memory Postgres, no mocks). Not imported by the app.
import { randomUUID } from "node:crypto";
import type { Db } from "@/server/db/client";
import { seedTestEnterprise } from "@/server/db/testing";
import { demoInput, demoMeta, clone } from "@/engine/scenario";
import type { EngineInput } from "@/engine/types";
import type { Actor } from "./util";

export const WEB: Actor = { label: "tester@example.com", source: "web" };

/** Enterprise with hubs A/B/C and the demo setup (fewer runs, so tests stay fast). */
export async function testEnterprise(db: Db, name = "Test enterprise", runs = 400) {
  const t = await seedTestEnterprise(db, name);
  const input: EngineInput = { ...clone(demoInput), n: runs };
  await db.query(`insert into engine_config(enterprise_id, input, meta) values ($1,$2::jsonb,$3::jsonb)`, [t.enterpriseId, JSON.stringify(input), JSON.stringify(demoMeta)]);
  return { ...t, input };
}

export const newOrderBody = (over: Record<string, unknown> = {}) => ({
  buyerName: "Test buyer", product: "Gift kit", qty: 1500, start: "2026-12-01", deadline: "2027-01-20", threshold: 0.8, clientEventId: randomUUID(), ...over,
});

export { randomUUID };
