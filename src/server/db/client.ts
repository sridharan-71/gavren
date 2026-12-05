import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { readFileSync, unlinkSync } from "node:fs";
import path from "node:path";

/** Minimal database interface shared by every repository. Plain PostgreSQL SQL with $1, $2… parameters. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Runs fn inside BEGIN/COMMIT; rolls back on any thrown error. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

/** Lists db/migrations/*.sql in name order. */
async function migrationFiles(): Promise<string[]> {
  return (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
}

/**
 * Applies pending db/migrations/*.sql in name order, once each, in ONE transaction.
 * A transaction-level advisory lock makes concurrent runs wait instead of applying twice.
 * Safe to call repeatedly; never drops or resets data.
 */
export async function migrate(db: Db): Promise<string[]> {
  const files = await migrationFiles();
  return db.transaction(async (tx) => {
    await tx.query(`select pg_advisory_xact_lock(7262315)`); // arbitrary constant key for GAVREN migrations
    await tx.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
    const done = new Set((await tx.query<{ name: string }>(`select name from schema_migrations`)).rows.map((r) => r.name));
    const applied: string[] = [];
    for (const f of files) {
      if (done.has(f)) continue;
      await execScript(tx, await readFile(path.join(MIGRATIONS_DIR, f), "utf8"));
      await tx.query(`insert into schema_migrations(name) values ($1)`, [f]);
      applied.push(f);
    }
    return applied;
  });
}

/** Names of migrations not yet applied (read-only). */
export async function pendingMigrations(db: Db): Promise<string[]> {
  const files = await migrationFiles();
  const exists = (await db.query<{ t: string | null }>(`select to_regclass('public.schema_migrations')::text as t`)).rows[0]?.t;
  if (!exists) return files;
  const done = new Set((await db.query<{ name: string }>(`select name from schema_migrations`)).rows.map((r) => r.name));
  return files.filter((f) => !done.has(f));
}

// Each driver exposes a raw multi-statement executor; store it beside the Db.
const scriptRunners = new WeakMap<Db, (sql: string) => Promise<void>>();
async function execScript(db: Db, sql: string) {
  const run = scriptRunners.get(db);
  if (!run) throw new Error("No script runner for this database handle");
  await run(sql);
}

/** PGlite (embedded PostgreSQL). dataDir undefined = in-memory (tests). */
/**
 * The embedded database must only be opened by ONE process at a time (two writers corrupt it), e.g.
 * `npm run db:seed` while `npm run dev` is running. A small lock file with the owner's pid prevents that.
 */
async function lockDataDir(dataDir: string): Promise<() => void> {
  const lock = path.join(dataDir, ".gavren.lock");
  try {
    const pid = Number((await readFile(lock, "utf8")).trim());
    if (pid && pid !== process.pid) {
      let alive = true;
      try { process.kill(pid, 0); } catch (e) { alive = (e as NodeJS.ErrnoException).code === "EPERM"; }
      if (alive) throw new Error(`The local database in ${dataDir} is in use by another process (pid ${pid}). Stop the running server (npm run dev / npm start) first, then try again.`);
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  await writeFile(lock, String(process.pid));
  const release = () => { try { if (readFileSync(lock, "utf8").trim() === String(process.pid)) unlinkSync(lock); } catch { /* already gone */ } };
  process.once("exit", release);
  return release;
}

export async function openPglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  let release = () => {};
  if (dataDir) { await mkdir(dataDir, { recursive: true }); release = await lockDataDir(dataDir); }
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  const wrap = (q: { query: typeof pg.query; exec: typeof pg.exec }, inTx: boolean): Db => {
    const db: Db = {
      query: async (sql, params) => ({ rows: (await q.query(sql, params as unknown[])).rows as never[] }),
      transaction: async (fn) => {
        if (inTx) return fn(db);
        return pg.transaction(async (tx) => fn(wrap(tx as unknown as typeof pg, true)));
      },
      close: async () => { if (!inTx) { await pg.close(); release(); } },
    };
    scriptRunners.set(db, async (sql) => { await q.exec(sql); });
    return db;
  };
  return wrap(pg, false);
}

/**
 * node-postgres for a hosted database (e.g. Neon or Supabase connection string).
 * Serverless: each function instance keeps a SMALL pool (PG_POOL_MAX, default 3); use the provider's
 * pooled connection string (Neon "-pooler" host, Supabase transaction pooler on port 6543) for the app.
 * Only unnamed parameterised queries are used, which is compatible with PgBouncer transaction mode.
 * TLS: use sslmode=require (or verify-full) in the URL. If the provider's certificate is not signed by a
 * public CA, put its CA certificate (PEM) in DATABASE_CA_CERT and certificates are verified against it.
 */
export async function openPostgres(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const ca = process.env.DATABASE_CA_CERT?.replace(/\\n/g, "\n");
  let connectionString = url;
  if (ca) { const u = new URL(url); u.searchParams.delete("sslmode"); connectionString = u.toString(); } // let `ssl` below apply
  const pool = new Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX ?? 3),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
  });
  pool.on("error", (e) => console.error("[db] idle client error", e.message)); // never crash the process on a dropped idle connection
  const fromClient = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }, inTx: boolean): Db => {
    const db: Db = {
      query: async (sql, params) => ({ rows: (await c.query(sql, params)).rows as never[] }),
      transaction: async (fn) => {
        if (inTx) return fn(db);
        const client = await pool.connect();
        try {
          await client.query("begin");
          const out = await fn(fromClient(client, true));
          await client.query("commit");
          return out;
        } catch (e) {
          await client.query("rollback");
          throw e;
        } finally {
          client.release();
        }
      },
      close: async () => { if (!inTx) await pool.end(); },
    };
    scriptRunners.set(db, async (sql) => { await c.query(sql); });
    return db;
  };
  return fromClient(pool, false);
}

const g = globalThis as unknown as { __gavrenDb?: Promise<Db> };

/**
 * The application database.
 * - DATABASE_URL set → hosted PostgreSQL. Migrations are NOT applied at request time (many serverless
 *   instances could start at once); run `npm run db:migrate` before deploying. If any are pending,
 *   requests fail with a clear message instead of running on an old schema.
 * - Otherwise → embedded PGlite in GAVREN_DATA_DIR (default ./.data/pglite), migrated on first use.
 *   Local development only: refused on Vercel, where the filesystem is not persistent.
 */
export function getDb(): Promise<Db> {
  if (!g.__gavrenDb) {
    g.__gavrenDb = (async () => {
      const url = process.env.DATABASE_URL;
      if (url) {
        const db = await openPostgres(url);
        const pending = await pendingMigrations(db);
        if (pending.length) throw new Error(`Database schema is out of date (pending: ${pending.join(", ")}). Run "npm run db:migrate".`);
        return db;
      }
      if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. A hosted PostgreSQL database is required on Vercel.");
      const db = await openPglite(process.env.GAVREN_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
      await migrate(db);
      return db;
    })().catch((e) => { g.__gavrenDb = undefined; throw e; });
  }
  return g.__gavrenDb;
}

/** For scripts: opens the configured database (MIGRATION_DATABASE_URL > DATABASE_URL_UNPOOLED > DATABASE_URL > local) and applies migrations. */
export async function openForMaintenance(): Promise<Db> {
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  const db = url ? await openPostgres(url) : await openPglite(process.env.GAVREN_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite"));
  await migrate(db);
  return db;
}
