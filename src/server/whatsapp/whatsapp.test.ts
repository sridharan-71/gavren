import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { createTestDb } from "@/server/db/testing";
import { createOrder, updateOrderStatus } from "@/server/core/orders";
import { computePromise } from "@/server/core/promises";
import { listAssignments, proposeAssignments, decideAssignment } from "@/server/core/assignments";
import { listLogs } from "@/server/core/logs";
import { newOrderBody, randomUUID, testEnterprise, WEB } from "@/server/core/testkit";
import { orderRef } from "@/contracts";
import { checkSignature, checkVerifyToken, signBody } from "./signature";
import { handleInbound, extractMessages } from "./inbound";
import { parseCommand } from "./grammar";
import { sendText } from "./outbound";

const SECRET = "test-app-secret-not-real";
let db: Db;
let E: Awaited<ReturnType<typeof testEnterprise>>;
let orderId = "";
let ref = "";
const PHONE_A = "+15555550111";
const PHONE_B = "+15555550112";
const NOW = new Date("2026-12-02T06:00:00Z"); // a Wednesday working day in IST

const payload = (from: string, text: string, id = `wamid.${randomUUID()}`) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "x", changes: [{ field: "messages", value: { messaging_product: "whatsapp", messages: [{ from: from.replace("+", ""), id, timestamp: "1", type: "text", text: { body: text } }] } }] }],
});

beforeAll(async () => {
  db = await createTestDb();
  E = await testEnterprise(db);
  await db.query(`insert into coordinator(enterprise_id, hub_id, phone_e164, label) values ($1,$2,$3,'Hub A coordinator'), ($1,$4,$5,'Hub B coordinator')`,
    [E.enterpriseId, E.hubs.A, PHONE_A, E.hubs.B, PHONE_B]);
  const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
  orderId = order.id; ref = orderRef(order.id);
  await computePromise(db, E.enterpriseId, orderId, { kind: "initial", clientEventId: randomUUID() }, WEB);
  await updateOrderStatus(db, E.enterpriseId, orderId, "promised", WEB);
  await proposeAssignments(db, E.enterpriseId, orderId, { items: Object.values(E.hubs).map((hubId) => ({ hubId, qty: 1500 })), clientEventId: randomUUID() }, WEB);
});
afterAll(async () => { await db.close(); });

describe("webhook signature", () => {
  const body = JSON.stringify(payload(PHONE_A, "HELP"));
  it("accepts a valid X-Hub-Signature-256", () => {
    expect(checkSignature(body, signBody(body, SECRET), SECRET)).toBe("ok");
  });
  it("rejects a wrong signature, a changed body, a missing header and a missing secret", () => {
    expect(checkSignature(body, signBody(body, "other-secret"), SECRET)).toBe("mismatch");
    expect(checkSignature(body + " ", signBody(body, SECRET), SECRET)).toBe("mismatch");
    expect(checkSignature(body, null, SECRET)).toBe("missing_header");
    expect(checkSignature(body, "sha256=abc", SECRET)).toBe("malformed");
    expect(checkSignature(body, signBody(body, SECRET), undefined)).toBe("missing_secret");
  });
  it("checks the GET verify token", () => {
    expect(checkVerifyToken("subscribe", "tok", "tok")).toBe(true);
    expect(checkVerifyToken("subscribe", "tok", "other")).toBe(false);
    expect(checkVerifyToken("unsubscribe", "tok", "tok")).toBe(false);
    expect(checkVerifyToken("subscribe", "tok", undefined)).toBe(false);
  });
});

describe("grammar", () => {
  it("reads the documented commands", () => {
    expect(parseCommand("LOG ab12cd A s1 done 40 rej 2")).toEqual({ kind: "log", ref: "ab12cd", hubCode: "A", stageIndex: 0, done: 40, rejected: 2, present: null, materialUsable: 0 });
    expect(parseCommand("log ab12cd b S2 done 9 present 4")).toMatchObject({ hubCode: "B", stageIndex: 1, done: 9, rejected: 0, present: 4 });
    expect(parseCommand("ACCEPT AB12CD")).toEqual({ kind: "accept", ref: "ab12cd" });
    expect(parseCommand("DECLINE ab12cd no fibre this week")).toEqual({ kind: "decline", ref: "ab12cd", reason: "no fibre this week" });
    expect(parseCommand(" yes ")).toEqual({ kind: "yes" });
    expect(parseCommand("DECLINE ab12cd")).toMatchObject({ kind: "error" });
    expect(parseCommand("LOG ab12cd A s1 done 4 rej 9")).toMatchObject({ kind: "error" });
    expect(parseCommand("LOG ab12cd D s1 done 4")).toMatchObject({ kind: "error" });
    expect(parseCommand("hello")).toMatchObject({ kind: "error" });
  });
  it("only extracts well-formed text messages", () => {
    expect(extractMessages({ entry: [{ changes: [{ value: { messages: [{ id: "1", from: "abc", type: "text", text: { body: "x" } }] } }] }] })).toEqual([]);
    expect(extractMessages(null)).toEqual([]);
    expect(extractMessages(payload(PHONE_A, "YES", "m1"))).toEqual([{ id: "m1", from: PHONE_A, text: "YES" }]);
  });
});

describe("inbound flow", () => {
  it("ignores senders who are not registered coordinators (no reply, nothing changed)", async () => {
    const r = await handleInbound(db, payload("+15555550999", `ACCEPT ${ref}`), NOW);
    expect(r).toMatchObject({ received: 1, ignored: 1, replies: [] });
    expect((await db.query<{ c: number }>(`select count(*)::int c from pending_update`)).rows[0].c).toBe(0);
  });

  it("deduplicates repeated deliveries of the same message id", async () => {
    const p = payload(PHONE_A, "HELP", "wamid.dup-1");
    const a = await handleInbound(db, p, NOW);
    const b = await handleInbound(db, p, NOW);
    expect(a.received).toBe(1);
    expect(b).toMatchObject({ received: 0, duplicates: 1, replies: [] });
  });

  it("asks for YES before applying a decision, then applies it through the core (source whatsapp)", async () => {
    const r1 = await handleInbound(db, payload(PHONE_B, `DECLINE ${ref} weavers at a wedding`), NOW);
    expect(r1.replies[0].body).toMatch(/Reply YES to confirm/);
    let b = (await listAssignments(db, E.enterpriseId, orderId)).find((a) => a.hubCode === "B")!;
    expect(b.status).toBe("proposed");
    const r2 = await handleInbound(db, payload(PHONE_B, "YES"), NOW);
    expect(r2.replies[0].body).toMatch(/^Declined/);
    b = (await listAssignments(db, E.enterpriseId, orderId)).find((a) => a.hubCode === "B")!;
    expect(b).toMatchObject({ status: "declined", reason: "weavers at a wedding", source: "whatsapp" });
    // a second YES has nothing to confirm
    expect((await handleInbound(db, payload(PHONE_B, "YES"), NOW)).replies[0].body).toMatch(/Nothing is waiting/);
  });

  it("NO cancels, and a coordinator cannot log for another hub", async () => {
    await handleInbound(db, payload(PHONE_A, `ACCEPT ${ref}`), NOW);
    expect((await handleInbound(db, payload(PHONE_A, "NO"), NOW)).replies[0].body).toMatch(/Cancelled/);
    expect((await listAssignments(db, E.enterpriseId, orderId)).find((a) => a.hubCode === "A")!.status).toBe("proposed");
    const r = await handleInbound(db, payload(PHONE_A, `LOG ${ref} B s1 done 10`), NOW);
    expect(r.replies[0].body).toMatch(/registered for Hub A/);
  });

  it("logs a stage after YES; the log is checked by the engine like any other", async () => {
    // put the order in production
    for (const a of await listAssignments(db, E.enterpriseId, orderId)) {
      if (a.status === "declined") await proposeAssignments(db, E.enterpriseId, orderId, { items: [{ hubId: a.hubId, qty: 1500 }], clientEventId: randomUUID() }, WEB);
    }
    for (const a of await listAssignments(db, E.enterpriseId, orderId)) if (a.status === "proposed") await decideAssignment(db, E.enterpriseId, a.id, { status: "accepted", reason: null }, WEB);

    const bad = await handleInbound(db, payload(PHONE_A, `LOG ${ref} A s2 done 40`), NOW);
    expect(bad.replies[0].body).toMatch(/YES/);
    const badYes = await handleInbound(db, payload(PHONE_A, "YES"), NOW);
    expect(badYes.replies[0].body).toMatch(/^Not saved/); // polishing 40 that were never cut

    const r1 = await handleInbound(db, payload(PHONE_A, `LOG ${ref} A s1 done 40 rej 2 present 6`), NOW);
    expect(r1.replies[0].body).toMatch(/done 40, rejected 2, present 6/);
    const yesId = `wamid.${randomUUID()}`;
    const r2 = await handleInbound(db, payload(PHONE_A, "YES", yesId), NOW);
    expect(r2.replies[0].body).toMatch(/^Saved/);
    // the same YES delivered again does nothing
    expect((await handleInbound(db, payload(PHONE_A, "YES", yesId), NOW)).duplicates).toBe(1);
    const logs = await listLogs(db, E.enterpriseId, orderId);
    expect(logs.stages).toEqual([expect.objectContaining({ date: "2026-12-02", hubCode: "A", stageIndex: 0, done: 40, rejected: 2, present: 6, source: "whatsapp" })]);
    const st = (await db.query<{ status: string }>(`select status from wa_inbound where wa_message_id = $1`, [yesId])).rows[0].status;
    expect(st).toBe("confirmed");
  });

  it("expires pending updates", async () => {
    await handleInbound(db, payload(PHONE_A, `LOG ${ref} A s1 done 5`), NOW);
    const later = new Date(NOW.getTime() + 31 * 60_000);
    expect((await handleInbound(db, payload(PHONE_A, "YES"), later)).replies[0].body).toMatch(/Nothing is waiting/);
  });
});

describe("outbound", () => {
  it("is a no-op without Cloud API credentials and never calls the network", async () => {
    let called = false;
    const r = await sendText("+15555550111", "hi", {} as NodeJS.ProcessEnv, (async () => { called = true; return new Response(); }) as typeof fetch);
    expect(r).toEqual({ sent: false, reason: "not_configured" });
    expect(called).toBe(false);
  });
  it("posts to the Cloud API when configured", async () => {
    let url = "";
    const r = await sendText("+15555550111", "hi", { WHATSAPP_PHONE_NUMBER_ID: "123", WHATSAPP_ACCESS_TOKEN: "t" } as unknown as NodeJS.ProcessEnv,
      (async (u: string) => { url = u; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch);
    expect(r.sent).toBe(true);
    expect(url).toBe("https://graph.facebook.com/v21.0/123/messages");
  });
});
