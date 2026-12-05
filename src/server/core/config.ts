// Enterprise engine configuration (hubs, stages, rates, materials, calendar). One row per enterprise.
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import type { EngineConfig } from "@/contracts";
import { PutEngineConfig } from "@/contracts";
import type { EngineInput, Meta } from "@/engine/types";
import { validateEngineInput } from "@/engine/validate";
import { clone } from "@/engine/scenario";
import { appendEvent, iso, type Actor } from "./util";

export async function getConfig(db: Db, enterpriseId: string): Promise<EngineConfig> {
  const r = await db.query<{ input: EngineInput; meta: Record<string, Meta>; updated_at: Date }>(
    `select input, meta, updated_at from engine_config where enterprise_id = $1`, [enterpriseId]);
  const row = r.rows[0];
  if (!row) throw new ApiError("NOT_FOUND", "No production setup yet for this enterprise.");
  return { enterpriseId, input: row.input, meta: row.meta ?? {}, updatedAt: iso(row.updated_at) };
}

/** Structural and engine checks. Returns plain-English problems (empty = valid). */
export function checkConfigInput(input: unknown, hubCount: number): string[] {
  const i = input as EngineInput;
  if (!i || typeof i !== "object" || !Array.isArray(i.hubs) || !i.packRate || !Array.isArray(i.holidays) || !Array.isArray(i.extraWorkdays))
    return ["The setup is incomplete: hubs, packing, holidays and extra working days are required."];
  if (i.hubs.some((h) => !h || !Array.isArray(h.stages) || !h.material || h.stages.some((s) => !s || !s.rate || !s.reject)))
    return ["Every hub needs its stages and material."];
  const errors: string[] = [];
  try { errors.push(...validateEngineInput(i)); } catch { return ["The setup has values of the wrong type."]; }
  if (i.hubs.length !== hubCount) errors.push(`The setup must describe exactly ${hubCount} hubs (one per registered hub).`);
  if (i.hubs.some((h) => h.stages.length > 10)) errors.push("At most 10 stages per hub are supported.");
  return errors;
}

export async function putConfig(db: Db, enterpriseId: string, body: unknown, actor: Actor): Promise<EngineConfig> {
  const parsed = PutEngineConfig.safeParse(body);
  if (!parsed.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", parsed.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const hubCount = (await db.query<{ c: number }>(`select count(*)::int as c from hub where enterprise_id = $1`, [enterpriseId])).rows[0].c;
  const errors = checkConfigInput(parsed.data.input, hubCount);
  if (errors.length) throw new ApiError("VALIDATION", "These inputs are impossible, so the setup was not saved.", errors.map((m) => ({ path: "input", message: m })));
  const input = parsed.data.input as unknown as EngineInput;
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into engine_config(enterprise_id, input, meta, updated_at) values ($1,$2::jsonb,$3::jsonb, now())
       on conflict (enterprise_id) do update set input = excluded.input, meta = excluded.meta, updated_at = now()`,
      [enterpriseId, JSON.stringify(input), JSON.stringify(parsed.data.meta)]);
    await appendEvent(tx, { enterpriseId, orderId: null, type: "config.updated", payload: { hubs: input.hubs.length, runs: input.n }, actor });
  });
  return getConfig(db, enterpriseId);
}

/** Engine input for one order: the enterprise setup with the order's quantity, dates and promise bar. */
export function orderInput(base: EngineInput, o: { qty: number; start: string; deadline: string; threshold: number }): EngineInput {
  const c = clone(base);
  c.qty = o.qty; c.start = o.start; c.deadline = o.deadline; c.threshold = o.threshold;
  return c;
}
