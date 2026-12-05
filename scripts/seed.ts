// Seeds the synthetic demo enterprise (core + quality data). Safe to run more than once.
// Usage: npm run db:seed   (uses DATABASE_URL if set, otherwise the local embedded database in ./.data/pglite)
import { openForMaintenance } from "../src/server/db/client";
import { demoCredentials } from "../src/server/core/auth";
import { seedCore } from "../src/server/seed/core";
import { seedQuality } from "../src/server/seed/quality";

async function main() {
  const creds = demoCredentials();
  if (!creds) throw new Error("Set DEMO_EMAIL and DEMO_PASSWORD to seed a production database.");

  const db = await openForMaintenance();
  const ids = await seedCore(db, { demoEmail: creds.email, demoPassword: creds.password });
  const q = await seedQuality(db, ids);
  console.log(`Seeded demo enterprise (synthetic data).`);
  console.log(`  Sign in:          ${creds.email}`);
  console.log(`  Live demo order:  /orders/${ids.liveOrderId}`);
  console.log(`  Buyer proof page: /b/${q.shareToken}`);
  await db.close();
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
