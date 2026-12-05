// Hubs and their WhatsApp coordinators (the allowlist for inbound messages).
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import { NewCoordinator, type Coordinator, type Hub } from "@/contracts";
import { appendEvent, isUuid, type Actor } from "./util";

export async function listHubs(db: Db, enterpriseId: string): Promise<Hub[]> {
  const r = await db.query<{ id: string; code: Hub["code"]; name: string; component: string; data_origin: Hub["dataOrigin"] }>(
    `select id, code, name, component, data_origin from hub where enterprise_id = $1 order by code`, [enterpriseId]);
  return r.rows.map((h) => ({ id: h.id, code: h.code, name: h.name, component: h.component, dataOrigin: h.data_origin }));
}

/** Shows only the last 4 digits. Full numbers never leave the server. */
export const maskPhone = (p: string) => `${p.slice(0, 3)}••••••${p.slice(-4)}`;

export async function listCoordinators(db: Db, enterpriseId: string): Promise<Coordinator[]> {
  const r = await db.query<{ id: string; hub_id: string; code: Coordinator["hubCode"]; phone_e164: string; label: string; active: boolean }>(
    `select c.id, c.hub_id, h.code, c.phone_e164, c.label, c.active from coordinator c join hub h on h.id = c.hub_id
     where c.enterprise_id = $1 order by h.code, c.created_at`, [enterpriseId]);
  return r.rows.map((c) => ({ id: c.id, hubId: c.hub_id, hubCode: c.code, phoneMasked: maskPhone(c.phone_e164), label: c.label, active: c.active }));
}

export async function addCoordinator(db: Db, enterpriseId: string, body: unknown, actor: Actor): Promise<Coordinator> {
  const p = NewCoordinator.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const v = p.data;
  const hub = (await db.query<{ id: string; code: Coordinator["hubCode"] }>(`select id, code from hub where id = $1 and enterprise_id = $2`, [v.hubId, enterpriseId])).rows[0];
  if (!hub) throw new ApiError("NOT_FOUND", "Hub not found.");
  const dup = (await db.query(`select 1 from coordinator where phone_e164 = $1`, [v.phoneE164])).rows[0];
  if (dup) throw new ApiError("CONFLICT", "This phone number is already registered.");
  return db.transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(`insert into coordinator(enterprise_id, hub_id, phone_e164, label) values ($1,$2,$3,$4) returning id`,
      [enterpriseId, hub.id, v.phoneE164, v.label]);
    await appendEvent(tx, { enterpriseId, orderId: null, type: "coordinator.added", payload: { hub: hub.code, label: v.label }, actor });
    return { id: r.rows[0].id, hubId: hub.id, hubCode: hub.code, phoneMasked: maskPhone(v.phoneE164), label: v.label, active: true };
  });
}

export async function setCoordinatorActive(db: Db, enterpriseId: string, id: string, active: boolean, actor: Actor): Promise<void> {
  if (!isUuid(id)) throw new ApiError("NOT_FOUND", "Coordinator not found.");
  const r = await db.query<{ id: string }>(`update coordinator set active = $3 where id = $1 and enterprise_id = $2 returning id`, [id, enterpriseId, active]);
  if (!r.rows[0]) throw new ApiError("NOT_FOUND", "Coordinator not found.");
  await appendEvent(db, { enterpriseId, orderId: null, type: active ? "coordinator.activated" : "coordinator.deactivated", payload: {}, actor });
}
