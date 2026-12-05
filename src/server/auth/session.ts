import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookies } from "next/headers";
import { ApiError } from "@/server/http";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const SESSION_COOKIE = "gavren_session";
const MAX_AGE_S = 60 * 60 * 12; // 12 hours

export interface Session { userId: string; enterpriseId: string; email: string; exp: number }

/** scrypt$<salt b64>$<hash b64> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, s, h] = stored.split("$");
  if (alg !== "scrypt" || !s || !h) return false;
  const expected = Buffer.from(h, "base64");
  const got = await scrypt(password, Buffer.from(s, "base64"), expected.length);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET (32+ chars) must be set in production");
  return "dev-only-insecure-session-secret-change-me!"; // local development only
}

const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function encodeSession(s: Omit<Session, "exp">, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...s, exp: Math.floor(now / 1000) + MAX_AGE_S })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(token: string | undefined, now = Date.now()): Session | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
    if (!s.userId || !s.enterpriseId || s.exp * 1000 < now) return null;
    return s;
  } catch { return null; }
}

export async function getSession(): Promise<Session | null> {
  const s = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (s) return s;
  // Public demo mode: visitors without a session work in the synthetic demo enterprise.
  const { isDemoMode, demoSession } = await import("./demo");
  return isDemoMode() ? demoSession() : null;
}

/** For route handlers: returns the session or throws UNAUTHORIZED. */
export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) throw new ApiError("UNAUTHORIZED", "Please sign in.");
  return s;
}

export const sessionCookieOptions = { httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE_S };
