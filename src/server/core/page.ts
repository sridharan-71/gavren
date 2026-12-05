// Server-component helpers: a verified session or a redirect to sign-in; NOT_FOUND → 404 page.
import { notFound, redirect } from "next/navigation";
import { getDb, type Db } from "@/server/db/client";
import { getSession, type Session } from "@/server/auth/session";
import { ApiError } from "@/server/http";

export async function pageSession(next?: string): Promise<{ s: Session; db: Db }> {
  const s = await getSession();
  if (!s) redirect(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  return { s, db: await getDb() };
}

export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) {
    if (e instanceof ApiError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
}
