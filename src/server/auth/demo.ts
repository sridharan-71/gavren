import { randomBytes } from "node:crypto";
import type { Db } from "@/server/db/client";
import type { Session } from "./session";

/**
 * Public demo mode (DEMO_MODE=1): no sign-in. Every visitor works in the synthetic demo enterprise.
 * Anyone with the link can view and change the demo data, so use it only with synthetic data.
 * Turn it off (unset DEMO_MODE) to require sign-in again; nothing else changes.
 */
export const isDemoMode = () => process.env.DEMO_MODE === "1";

const DEMO_EMAIL = "demo@gavren.local";
const g = globalThis as unknown as { __gavrenDemo?: Promise<Omit<Session, "exp">> };

/** Creates the demo enterprise once (with an advisory lock, safe across instances) and returns its staff identity. */
export async function ensureDemoData(db: Db): Promise<Omit<Session, "exp">> {
  const find = async () => (await db.query<{ id: string; enterprise_id: string; email: string }>(
    `select u.id, u.enterprise_id, u.email from staff_user u join enterprise e on e.id = u.enterprise_id
      where e.data_origin = 'synthetic' order by (u.email = $1) desc, u.created_at limit 1`, [DEMO_EMAIL])).rows[0];
  let u = await find();
  if (!u) {
    await db.transaction(async (tx) => {
      await tx.query(`select pg_advisory_xact_lock(7262316)`); // one instance seeds; the others wait
      if ((await tx.query(`select 1 from staff_user limit 1`)).rows.length) return;
      const { seedCore } = await import("@/server/seed/core");
      const { seedQuality } = await import("@/server/seed/quality");
      // Random password: the account is only used through demo mode, never signed into directly.
      const ids = await seedCore(tx, { demoEmail: DEMO_EMAIL, demoPassword: randomBytes(24).toString("base64url") });
      await seedQuality(tx, ids);
    });
    u = await find();
  }
  if (!u) throw new Error("Demo data could not be created.");
  return { userId: u.id, enterpriseId: u.enterprise_id, email: u.email };
}

/** The demo visitor's session (cached per server instance). */
export function demoSession(): Promise<Session> {
  if (!g.__gavrenDemo) {
    g.__gavrenDemo = (async () => {
      const { getDb } = await import("@/server/db/client");
      return ensureDemoData(await getDb());
    })().catch((e) => { g.__gavrenDemo = undefined; throw e; });
  }
  return g.__gavrenDemo.then((s) => ({ ...s, exp: Math.floor(Date.now() / 1000) + 3600 }));
}
