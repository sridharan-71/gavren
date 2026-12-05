import { describe, it, expect, afterAll } from "vitest";
import { crossSiteWrite } from "@/middleware";
import { createTestDb } from "@/server/db/testing";
import { clearLoginFailures, ipHash, LOGIN_LIMITS, loginThrottled, noteLoginFailure } from "@/server/core/auth";
import { decodeSession, encodeSession, hashPassword, verifyPassword } from "./session";
import { migrate, pendingMigrations } from "@/server/db/client";

const req = (method: string, path: string, headers: Record<string, string> = {}, host = "gavren.example.com") =>
  ({ method, headers: new Headers(headers), nextUrl: { pathname: path, host } });

describe("cross-site write protection", () => {
  it("blocks a browser POST from another site", () => {
    expect(crossSiteWrite(req("POST", "/api/orders", { origin: "https://evil.example" }))).toBe(true);
    expect(crossSiteWrite(req("POST", "/api/orders", { "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(crossSiteWrite(req("DELETE", "/api/share-links/x", { origin: "null" }))).toBe(true);
  });
  it("allows same-site writes, reads, non-browser clients and the signed webhook", () => {
    expect(crossSiteWrite(req("POST", "/api/orders", { origin: "https://gavren.example.com" }))).toBe(false);
    expect(crossSiteWrite(req("GET", "/api/orders", { origin: "https://evil.example" }))).toBe(false);
    expect(crossSiteWrite(req("POST", "/api/orders"))).toBe(false);
    expect(crossSiteWrite(req("POST", "/api/whatsapp/webhook", { origin: "https://graph.facebook.com" }))).toBe(false);
  });
});

describe("sessions and passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("s3cret-pass"), b = await hashPassword("s3cret-pass");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$")).toBe(true);
    expect(await verifyPassword("s3cret-pass", a)).toBe(true);
    expect(await verifyPassword("wrong", a)).toBe(false);
  });
  it("rejects tampered and expired session cookies", () => {
    const t = encodeSession({ userId: "u1", enterpriseId: "e1", email: "a@b.c" }, Date.parse("2026-12-05T00:00:00Z"));
    expect(decodeSession(t, Date.parse("2026-12-05T01:00:00Z"))?.enterpriseId).toBe("e1");
    expect(decodeSession(t, Date.parse("2026-12-05T13:00:00Z"))).toBeNull(); // 12 h lifetime
    const [p, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, "base64url").toString()), enterpriseId: "e2" })).toString("base64url");
    expect(decodeSession(`${forged}.${sig}`, Date.parse("2026-12-05T01:00:00Z"))).toBeNull();
  });
});

describe("database-backed sign-in throttle and migrations", async () => {
  const db = await createTestDb();
  afterAll(() => db.close());
  it("throttles an email after the failure limit and clears on success", async () => {
    for (let i = 0; i < LOGIN_LIMITS.perEmail; i++) await noteLoginFailure(db, "Demo@X.test", `10.0.0.${i}`);
    expect(await loginThrottled(db, "demo@x.test", "10.9.9.9")).toBe(true);
    expect(await loginThrottled(db, "other@x.test", "10.9.9.9")).toBe(false);
    await clearLoginFailures(db, "demo@x.test");
    expect(await loginThrottled(db, "demo@x.test", "10.9.9.9")).toBe(false);
  });
  it("throttles one IP trying many emails, and stores only a hash of it", async () => {
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) await noteLoginFailure(db, `u${i}@x.test`, "203.0.113.7");
    expect(await loginThrottled(db, "fresh@x.test", "203.0.113.7")).toBe(true);
    const raw = (await db.query<{ c: number }>(`select count(*)::int c from login_attempt where ip_hash like '%203.0.113%'`)).rows[0].c;
    expect(raw).toBe(0);
    expect(ipHash("203.0.113.7")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("reports no pending migrations once applied, and concurrent runs apply nothing twice", async () => {
    expect(await pendingMigrations(db)).toEqual([]);
    const runs = await Promise.all([migrate(db), migrate(db)]);
    expect(runs.flat()).toEqual([]);
  });
});
