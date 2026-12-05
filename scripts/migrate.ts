// Applies pending database migrations. Never drops or resets data; safe to run repeatedly.
// Usage: npm run db:migrate
//   Uses MIGRATION_DATABASE_URL or DATABASE_URL_UNPOOLED if set (a direct, non-pooled connection is best for schema changes),
//   otherwise DATABASE_URL, otherwise the local embedded database in ./.data/pglite.
import { migrate, openPglite, openPostgres } from "../src/server/db/client";
import path from "node:path";

async function main() {
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const target = url ? `hosted PostgreSQL (${new URL(url).hostname})` : "local embedded database";
  const db = url ? await openPostgres(url) : await openPglite(process.env.GAVREN_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
  const applied = await migrate(db);
  console.log(applied.length ? `Applied to ${target}: ${applied.join(", ")}` : `No pending migrations on ${target}.`);
  await db.close();
}

main().catch((e) => { console.error("Migration failed:", e instanceof Error ? e.message : e); process.exit(1); });
