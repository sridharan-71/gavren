// Seeds the core (operations) demo data only. The full demo seed is scripts/seed.ts.
// Usage: npx tsx scripts/seed-core.ts   (uses DATABASE_URL, or embedded PGlite in GAVREN_DATA_DIR / ./.data/pglite)
import { openForMaintenance as getDb } from "@/server/db/client";
import { seedCore } from "@/server/seed/core";
import { demoCredentials } from "@/server/core/auth";

async function main() {
  const creds = demoCredentials();
  if (!creds) throw new Error("Set DEMO_EMAIL and DEMO_PASSWORD (required in production).");
  const db = await getDb();
  const ids = await seedCore(db, { demoEmail: creds.email, demoPassword: creds.password });
  console.log(`Core seed done (synthetic). Enterprise ${ids.enterpriseId}; live order ${ids.liveOrderId}; ${ids.closedOrderIds.length} closed orders. Sign in as ${creds.email}.`);
  await db.close();
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
