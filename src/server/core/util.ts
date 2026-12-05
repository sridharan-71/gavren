// Small helpers shared by the core services. No I/O beyond the Db handle passed in.
import { createHash } from "node:crypto";
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import type { Source } from "@/contracts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);

/**
 * Deterministic UUID derived from a base id and a salt. Used to give every row of one request its own
 * idempotency key (e.g. one clientEventId → one key per hub), so a retried request maps to the same rows.
 */
export function deriveUuid(base: string, salt: string): string {
  const h = createHash("sha256").update(`${base}:${salt}`).digest("hex");
  const v = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${v}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Postgres timestamps come back as Date (both drivers); dates are selected as ::text. */
export const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : String(v));
export const num = (v: unknown): number => (typeof v === "number" ? v : Number(v));

/** Who did something, for event_log and audit. */
export interface Actor { label: string; source: Source }

export async function appendEvent(db: Db, e: { enterpriseId: string; orderId: string | null; type: string; payload?: Record<string, unknown>; actor: Actor | { label: string; source: "system" } }) {
  await db.query(
    `insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,$3,$4::jsonb,$5,$6)`,
    [e.enterpriseId, e.orderId, e.type, JSON.stringify(e.payload ?? {}), e.actor.label, e.actor.source],
  );
}

/** Loads an order row id/status/dates for this enterprise or throws NOT_FOUND (also for malformed ids). */
export async function requireOrderRow(db: Db, enterpriseId: string, orderId: string) {
  if (!isUuid(orderId)) throw new ApiError("NOT_FOUND", "Order not found.");
  const r = await db.query<{ id: string; status: string; qty: number; start: string; deadline: string; threshold: string | number }>(
    `select id, status, qty, start_date::text as start, deadline::text as deadline, threshold from orders where id = $1 and enterprise_id = $2`,
    [orderId, enterpriseId]);
  if (!r.rows[0]) throw new ApiError("NOT_FOUND", "Order not found.");
  const o = r.rows[0];
  return { ...o, threshold: num(o.threshold), qty: num(o.qty) };
}

/** Today's date in India (YYYY-MM-DD). Hubs work on local days. */
export function todayIST(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** Reads a JSON body without throwing (invalid JSON → null, which the schemas then reject). */
export async function readJson(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return null; }
}
