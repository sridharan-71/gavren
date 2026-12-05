// Staff sign-in. The HMAC-signed cookie itself is made and checked by src/server/auth/session.ts.
import { createHash } from "node:crypto";
import type { Db } from "@/server/db/client";
import { hashPassword, verifyPassword } from "@/server/auth/session";
import type { Me } from "@/contracts";

let dummyHash: Promise<string> | null = null;

/** Returns the user if email and password match. Same work whether or not the email exists. */
export async function checkLogin(db: Db, email: string, password: string): Promise<{ userId: string; enterpriseId: string; email: string } | null> {
  const r = await db.query<{ id: string; enterprise_id: string; email: string; password_hash: string }>(
    `select id, enterprise_id, email, password_hash from staff_user where lower(email) = lower($1)`, [email.trim()]);
  const u = r.rows[0];
  if (!u) {
    dummyHash ??= hashPassword("not-a-real-password-for-timing-only");
    await verifyPassword(password, await dummyHash);
    return null;
  }
  return (await verifyPassword(password, u.password_hash)) ? { userId: u.id, enterpriseId: u.enterprise_id, email: u.email } : null;
}

export async function getMe(db: Db, s: { userId: string; enterpriseId: string; email: string }): Promise<Me | null> {
  const r = await db.query<{ name: string; data_origin: string }>(
    `select e.name, e.data_origin from staff_user u join enterprise e on e.id = u.enterprise_id where u.id = $1 and e.id = $2`, [s.userId, s.enterpriseId]);
  if (!r.rows[0]) return null;
  return { userId: s.userId, email: s.email, enterpriseId: s.enterpriseId, enterpriseName: r.rows[0].name, synthetic: r.rows[0].data_origin === "synthetic", demo: process.env.DEMO_MODE === "1" };
}

/**
 * Sign-in throttle stored in the database, so it holds across serverless instances.
 * Limits: 8 failures per email or 30 per client IP within 15 minutes. The IP is stored only as a hash.
 */
export const LOGIN_LIMITS = { perEmail: 8, perIp: 30, windowMinutes: 15 };
const emailKey = (email: string) => email.trim().toLowerCase();
export const ipHash = (ip: string) => createHash("sha256").update(`gavren-login:${ip}`).digest("hex");

export async function loginThrottled(db: Db, email: string, ip: string): Promise<boolean> {
  const r = await db.query<{ by_email: number; by_ip: number }>(
    `select count(*) filter (where email_key = $1)::int as by_email, count(*) filter (where ip_hash = $2)::int as by_ip
       from login_attempt where at > now() - make_interval(mins => $3) and (email_key = $1 or ip_hash = $2)`,
    [emailKey(email), ipHash(ip), LOGIN_LIMITS.windowMinutes]);
  const { by_email, by_ip } = r.rows[0];
  return by_email >= LOGIN_LIMITS.perEmail || by_ip >= LOGIN_LIMITS.perIp;
}
export async function noteLoginFailure(db: Db, email: string, ip: string) {
  await db.query(`insert into login_attempt(email_key, ip_hash) values ($1, $2)`, [emailKey(email), ipHash(ip)]);
  await db.query(`delete from login_attempt where at < now() - interval '1 day'`);
}
export async function clearLoginFailures(db: Db, email: string) {
  await db.query(`delete from login_attempt where email_key = $1`, [emailKey(email)]);
}
/** Client IP as reported by the hosting proxy (first x-forwarded-for entry). */
export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

/** Demo account credentials: from DEMO_EMAIL / DEMO_PASSWORD; a local default only outside production. */
export function demoCredentials(env: NodeJS.ProcessEnv = process.env): { email: string; password: string } | null {
  if (env.DEMO_EMAIL && env.DEMO_PASSWORD) return { email: env.DEMO_EMAIL.trim().toLowerCase(), password: env.DEMO_PASSWORD };
  if (env.NODE_ENV === "production") return null;
  return { email: "demo@gavren.local", password: "gavren-demo" };
}
