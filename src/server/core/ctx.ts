// Shared start of every staff route: a verified session, the database, and the acting user.
import { getDb, type Db } from "@/server/db/client";
import { requireSession, type Session } from "@/server/auth/session";
import type { Actor } from "./util";

export async function staff(): Promise<{ s: Session; db: Db; actor: Actor }> {
  const s = await requireSession();
  const db = await getDb();
  return { s, db, actor: { label: s.email, source: "web" } };
}

/** Next 15 route params are a Promise. */
export type Params<K extends string> = { params: Promise<Record<K, string>> };
