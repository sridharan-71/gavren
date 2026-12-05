// Read-only buyer links. Token = 32 random bytes, base64url (43 chars). Expired or revoked links behave like unknown ones.
import { randomBytes } from "node:crypto";
import type { Db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { isoTs, requireOrder } from "./scope";
import type { ShareLinkView } from "./types";

export const newToken = () => randomBytes(32).toString("base64url");
export const TOKEN_RE = /^[A-Za-z0-9_-]{40,128}$/;

const SELECT = `select s.token, s.order_id as "orderId", ${isoTs("s.expires_at")} as "expiresAt", ${isoTs("s.revoked_at")} as "revokedAt", ${isoTs("s.created_at")} as "createdAt",
  (s.revoked_at is null and s.expires_at > $NOW) as active from share_link s join orders o on o.id = s.order_id`;
const sel = (nowParam: number) => SELECT.replace("$NOW", `$${nowParam}`);
const view = (r: Omit<ShareLinkView, "path">): ShareLinkView => ({ ...r, path: `/b/${r.token}` });

export async function createShareLink(db: Db, enterpriseId: string, orderId: string, days: number, now = new Date()): Promise<ShareLinkView> {
  await requireOrder(db, enterpriseId, orderId);
  const token = newToken();
  const expires = new Date(now.getTime() + days * 86400_000);
  await db.query(`insert into share_link(token, order_id, expires_at, created_at) values ($1,$2,$3,$4)`, [token, orderId, expires.toISOString(), now.toISOString()]);
  await db.query(`insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,'share_link.created',$3::jsonb,'staff','web')`,
    [enterpriseId, orderId, JSON.stringify({ days, expiresAt: expires.toISOString() })]);
  return view((await db.query<Omit<ShareLinkView, "path">>(`${sel(2)} where s.token = $1`, [token, now.toISOString()])).rows[0]);
}

export async function listShareLinks(db: Db, enterpriseId: string, orderId: string, now = new Date()): Promise<ShareLinkView[]> {
  await requireOrder(db, enterpriseId, orderId);
  return (await db.query<Omit<ShareLinkView, "path">>(`${sel(3)} where s.order_id = $1 and o.enterprise_id = $2 order by s.created_at desc`, [orderId, enterpriseId, now.toISOString()])).rows.map(view);
}

export async function revokeShareLink(db: Db, enterpriseId: string, token: string, now = new Date()): Promise<ShareLinkView> {
  if (!TOKEN_RE.test(token)) throw new ApiError("NOT_FOUND", "Link not found.");
  const r = (await db.query<{ orderId: string }>(
    `update share_link s set revoked_at = coalesce(s.revoked_at, $3) from orders o
      where s.token = $1 and o.id = s.order_id and o.enterprise_id = $2 returning s.order_id as "orderId"`, [token, enterpriseId, now.toISOString()])).rows[0];
  if (!r) throw new ApiError("NOT_FOUND", "Link not found.");
  await db.query(`insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,'share_link.revoked','{}'::jsonb,'staff','web')`, [enterpriseId, r.orderId]);
  return view((await db.query<Omit<ShareLinkView, "path">>(`${sel(2)} where s.token = $1`, [token, now.toISOString()])).rows[0]);
}

/** Public: the order id behind a valid (known, unexpired, unrevoked) token, else null. */
export async function resolveShareLink(db: Db, token: string, now = new Date()): Promise<string | null> {
  if (typeof token !== "string" || !TOKEN_RE.test(token)) return null;
  const r = (await db.query<{ orderId: string }>(
    `select order_id as "orderId" from share_link where token = $1 and revoked_at is null and expires_at > $2`, [token, now.toISOString()])).rows[0];
  return r?.orderId ?? null;
}
