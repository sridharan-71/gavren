import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/server/db/client";
import { createTestDb } from "@/server/db/testing";
import { ApiError } from "@/server/http";
import { simulate } from "@/engine/simulate";
import { fromLogs, generateDemoLog } from "@/engine/repromise";
import { clone } from "@/engine/scenario";
import { createOrder, getOrder, listOrders, updateOrderStatus } from "./orders";
import { computePromise, listPromises, offerFor } from "./promises";
import { decideAssignment, listAssignments, proposeAssignments, suggestAllocation } from "./assignments";
import { listLogs, postLogs } from "./logs";
import { getConfig, orderInput, putConfig } from "./config";
import { getOrderDetail, listEvents } from "./detail";
import { fromDayLogs, toDayLogs } from "./toDayLogs";
import { newOrderBody, randomUUID, testEnterprise, WEB } from "./testkit";

let db: Db;
let E: Awaited<ReturnType<typeof testEnterprise>>;
let OTHER: Awaited<ReturnType<typeof testEnterprise>>;
beforeAll(async () => {
  db = await createTestDb();
  E = await testEnterprise(db, "Enterprise one");
  OTHER = await testEnterprise(db, "Enterprise two");
});
afterAll(async () => { await db.close(); });

const code = async (p: Promise<unknown>) => { try { await p; return "OK"; } catch (e) { return e instanceof ApiError ? e.code : `THROWN:${String(e)}`; } };

/** Order that is promised and accepted by every hub (so it is in production). */
async function orderInProduction(ent = E) {
  const { order } = await createOrder(db, ent.enterpriseId, newOrderBody(), WEB);
  await computePromise(db, ent.enterpriseId, order.id, { kind: "initial", clientEventId: randomUUID() }, WEB);
  await updateOrderStatus(db, ent.enterpriseId, order.id, "promised", WEB);
  const { assignments } = await proposeAssignments(db, ent.enterpriseId, order.id,
    { items: Object.values(ent.hubs).map((hubId) => ({ hubId, qty: 1500 })), clientEventId: randomUUID() }, WEB);
  for (const a of assignments) await decideAssignment(db, ent.enterpriseId, a.id, { status: "accepted", reason: null }, WEB);
  return order.id;
}

/** Synthetic logs for an order as API batches (one per day). */
function batches(days: ReturnType<typeof generateDemoLog>) {
  const rows = fromDayLogs(days);
  return days.map((d) => ({
    stages: rows.stages.filter((s) => s.date === d.date).map((s) => ({ ...s, source: "web" as const, clientEventId: randomUUID() })),
    pack: { date: d.date, packed: d.packed, source: "web" as const, clientEventId: randomUUID() },
  }));
}

describe("orders", () => {
  it("creates an order once per clientEventId (replay returns the same order)", async () => {
    const body = newOrderBody();
    const a = await createOrder(db, E.enterpriseId, body, WEB);
    const b = await createOrder(db, E.enterpriseId, body, WEB);
    expect(a.replay).toBe(false);
    expect(b.replay).toBe(true);
    expect(b.order.id).toBe(a.order.id);
    const n = (await db.query<{ c: number }>(`select count(*)::int c from orders where client_event_id = $1`, [body.clientEventId])).rows[0].c;
    expect(n).toBe(1);
    const ev = await listEvents(db, E.enterpriseId, a.order.id);
    expect(ev.filter((e) => e.type === "order.created")).toHaveLength(1);
    expect(a.order.dataOrigin).toBe("synthetic");
  });

  it("rejects invalid forms with field errors", async () => {
    try { await createOrder(db, E.enterpriseId, newOrderBody({ qty: 0, deadline: "2026-11-01" }), WEB); expect.unreachable(); } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      const paths = ((e as ApiError).details as { path: string }[]).map((d) => d.path);
      expect(paths).toContain("qty");
    }
    expect(await code(createOrder(db, E.enterpriseId, newOrderBody({ deadline: "2027-12-31" }), WEB))).toBe("VALIDATION"); // beyond the horizon
  });

  it("keeps enterprises apart: another enterprise's order is NOT_FOUND everywhere", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
    const O = OTHER.enterpriseId;
    expect(await code(getOrder(db, O, order.id))).toBe("NOT_FOUND");
    expect(await code(getOrderDetail(db, O, order.id))).toBe("NOT_FOUND");
    expect(await code(computePromise(db, O, order.id, { kind: "initial", clientEventId: randomUUID() }, WEB))).toBe("NOT_FOUND");
    expect(await code(listLogs(db, O, order.id))).toBe("NOT_FOUND");
    expect(await code(updateOrderStatus(db, O, order.id, "cancelled", WEB))).toBe("NOT_FOUND");
    expect(await code(proposeAssignments(db, O, order.id, { items: [{ hubId: OTHER.hubs.A, qty: 5 }], clientEventId: randomUUID() }, WEB))).toBe("NOT_FOUND");
    expect(await code(getOrder(db, O, "not-a-uuid"))).toBe("NOT_FOUND");
    expect((await listOrders(db, O)).some((o) => o.id === order.id)).toBe(false);
    // the other enterprise cannot use this enterprise's hub either
    const own = (await createOrder(db, O, newOrderBody(), WEB)).order.id;
    expect(await code(proposeAssignments(db, O, own, { items: [{ hubId: E.hubs.A, qty: 5 }], clientEventId: randomUUID() }, WEB))).toBe("NOT_FOUND");
    const a = (await proposeAssignments(db, E.enterpriseId, order.id, { items: [{ hubId: E.hubs.A, qty: 5 }], clientEventId: randomUUID() }, WEB)).assignments[0];
    expect(await code(decideAssignment(db, O, a.id, { status: "accepted", reason: null }, WEB))).toBe("NOT_FOUND");
  });

  it("only allows the documented status moves", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
    expect(await code(updateOrderStatus(db, E.enterpriseId, order.id, "promised", WEB))).toBe("CONFLICT"); // no promise yet
    expect(await code(updateOrderStatus(db, E.enterpriseId, order.id, "delivered", WEB))).toBe("CONFLICT");
    await computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: randomUUID() }, WEB);
    expect((await updateOrderStatus(db, E.enterpriseId, order.id, "promised", WEB)).status).toBe("promised");
    expect(await code(updateOrderStatus(db, E.enterpriseId, order.id, "in_production", WEB))).toBe("CONFLICT"); // hubs not accepted
    expect((await updateOrderStatus(db, E.enterpriseId, order.id, "cancelled", WEB)).status).toBe("cancelled");
    expect(await code(updateOrderStatus(db, E.enterpriseId, order.id, "promised", WEB))).toBe("CONFLICT");
  });
});

describe("feasibility", () => {
  it("stores exactly what a direct engine call gives for the same seed and inputs", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody({ qty: 1200 }), WEB);
    const { promise, replay } = await computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: randomUUID() }, WEB);
    expect(replay).toBe(false);
    const direct = simulate(orderInput(E.input, { qty: 1200, start: "2026-12-01", deadline: "2027-01-20", threshold: 0.8 }));
    expect(promise.pOnTime).toBe(direct.pOnTime);
    expect(promise.qSafe).toBe(direct.qSafe);
    expect(promise.p50).toBe(direct.p50);
    expect(promise.p80).toBe(direct.p80);
    expect(promise.seed).toBe(E.input.seed);
    expect(promise.runs).toBe(E.input.n);
    expect(promise.detail?.kitsByDeadline).toEqual(Array.from(direct.kitsByDeadline));
    expect(promise.decision).toBe(offerFor(promise.inputs, direct).decision);
    // stored inputs reproduce the result exactly
    expect(simulate(promise.inputs).pOnTime).toBe(promise.pOnTime);
  });

  it("is idempotent and applies chosen fix levers", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
    const cid = randomUUID();
    const a = await computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: cid }, WEB);
    const b = await computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: cid }, WEB);
    expect(b.replay).toBe(true);
    expect(b.promise.id).toBe(a.promise.id);
    const withFix = await computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: randomUUID(), levers: ["add2-1"] }, WEB);
    expect(withFix.promise.levers).toEqual(["add2-1"]);
    expect(withFix.promise.inputs.hubs[1].stages[0].artisans).toBe(E.input.hubs[1].stages[0].artisans + 2);
    expect(withFix.promise.pOnTime).toBeGreaterThanOrEqual(a.promise.pOnTime);
    expect(await code(computePromise(db, E.enterpriseId, order.id, { kind: "initial", clientEventId: randomUUID(), levers: ["nope"] }, WEB))).toBe("VALIDATION");
    expect((await listPromises(db, E.enterpriseId, order.id))).toHaveLength(2);
  });
});

describe("hub allocation and decisions", () => {
  it("suggests each hub's part with capacity, and a decline needs a reason", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
    const sug = await suggestAllocation(db, E.enterpriseId, order.id);
    expect(sug.map((s) => s.hubCode)).toEqual(["A", "B", "C"]);
    sug.forEach((s) => { expect(s.qty).toBe(1500); expect(s.dailyCapacity).toBeGreaterThan(0); expect(s.daysNeeded).toBe(Math.ceil(1500 / s.dailyCapacity)); });

    const body = { items: sug.map((s) => ({ hubId: s.hubId, qty: s.qty })), clientEventId: randomUUID() };
    const first = await proposeAssignments(db, E.enterpriseId, order.id, body, WEB);
    const again = await proposeAssignments(db, E.enterpriseId, order.id, body, WEB);
    expect(first.replay).toBe(false);
    expect(again.replay).toBe(true);
    expect(first.assignments.every((a) => a.status === "proposed")).toBe(true);

    const b = first.assignments.find((a) => a.hubCode === "B")!;
    expect(await code(decideAssignment(db, E.enterpriseId, b.id, { status: "declined", reason: null }, WEB))).toBe("VALIDATION");
    expect(await code(decideAssignment(db, E.enterpriseId, b.id, { status: "declined", reason: "   " }, WEB))).toBe("VALIDATION");
    const d = await decideAssignment(db, E.enterpriseId, b.id, { status: "declined", reason: "Festival week" }, WEB);
    expect(d.assignment.status).toBe("declined");
    expect(d.assignment.reason).toBe("Festival week");
    const ev = await listEvents(db, E.enterpriseId, order.id);
    expect(ev.find((e) => e.type === "assignment.declined")?.payload).toMatchObject({ hub: "B", reason: "Festival week" });
    // re-ask the hub: back to proposed; the decline stays visible on the order
    await proposeAssignments(db, E.enterpriseId, order.id, { items: [{ hubId: E.hubs.B, qty: 1400 }], clientEventId: randomUUID() }, WEB);
    const after = (await listAssignments(db, E.enterpriseId, order.id)).find((a) => a.hubCode === "B")!;
    expect(after).toMatchObject({ status: "proposed", qty: 1400, reason: null });
    const detail = await getOrderDetail(db, E.enterpriseId, order.id);
    expect(detail.declines).toEqual([expect.objectContaining({ hubCode: "B", reason: "Festival week" })]);
  });

  it("moves a promised order into production when every hub accepts", async () => {
    const id = await orderInProduction();
    expect((await getOrder(db, E.enterpriseId, id)).status).toBe("in_production");
  });
});

describe("daily logs", () => {
  it("stores each row once per clientEventId and replays a repeated batch", async () => {
    const id = await orderInProduction();
    const [day1] = batches(generateDemoLog(orderInput(E.input, { qty: 1500, start: "2026-12-01", deadline: "2027-01-20", threshold: 0.8 }), 1));
    const a = await postLogs(db, E.enterpriseId, id, day1, WEB);
    const b = await postLogs(db, E.enterpriseId, id, day1, WEB);
    expect(a.replay).toBe(false);
    expect(b.replay).toBe(true);
    expect(b.stages.map((s) => s.id)).toEqual(a.stages.map((s) => s.id));
    const rows = await listLogs(db, E.enterpriseId, id);
    expect(rows.stages).toHaveLength(day1.stages.length);
    expect(rows.packs).toHaveLength(1);
  });

  it("rejects rejected > done, impossible flows and future days", async () => {
    const id = await orderInProduction();
    const row = { date: "2026-12-01", hubCode: "A", stageIndex: 0, present: 5, done: 10, rejected: 11, starved: false, materialUsable: 0, source: "web", clientEventId: randomUUID() };
    expect(await code(postLogs(db, E.enterpriseId, id, { stages: [row], pack: null }, WEB))).toBe("VALIDATION");
    // stage 2 cannot process more than stage 1 produced
    const s2 = { ...row, stageIndex: 1, done: 50, rejected: 0, clientEventId: randomUUID() };
    expect(await code(postLogs(db, E.enterpriseId, id, { stages: [s2], pack: null }, WEB))).toBe("VALIDATION");
    // more present than the team
    expect(await code(postLogs(db, E.enterpriseId, id, { stages: [{ ...row, rejected: 0, present: 99, clientEventId: randomUUID() }], pack: null }, WEB))).toBe("VALIDATION");
    expect(await code(postLogs(db, E.enterpriseId, id, { stages: [{ ...row, rejected: 0, date: "2099-01-05", clientEventId: randomUUID() }], pack: null }, WEB))).toBe("VALIDATION");
    expect((await listLogs(db, E.enterpriseId, id)).stages).toHaveLength(0);
  });

  it("treats a new row for the same stage and day as a correction", async () => {
    const id = await orderInProduction();
    const base = { date: "2026-12-01", hubCode: "A" as const, stageIndex: 0, present: 5, done: 30, rejected: 1, starved: false, materialUsable: 0, source: "web" as const };
    await postLogs(db, E.enterpriseId, id, { stages: [{ ...base, clientEventId: randomUUID() }], pack: null }, WEB);
    await postLogs(db, E.enterpriseId, id, { stages: [{ ...base, done: 33, clientEventId: randomUUID() }], pack: null }, WEB);
    const rows = await listLogs(db, E.enterpriseId, id);
    expect(rows.stages).toHaveLength(1);
    expect(rows.stages[0].done).toBe(33);
    expect((await listEvents(db, E.enterpriseId, id)).some((e) => e.type === "log.corrected")).toBe(true);
  });

  it("refuses logs for a draft order", async () => {
    const { order } = await createOrder(db, E.enterpriseId, newOrderBody(), WEB);
    const row = { date: "2026-12-01", hubCode: "A", stageIndex: 0, present: 5, done: 10, rejected: 0, source: "web", clientEventId: randomUUID() };
    expect(await code(postLogs(db, E.enterpriseId, order.id, { stages: [row] }, WEB))).toBe("CONFLICT");
  });
});

describe("re-promise", () => {
  it("matches the engine's fromLogs + simulate and explains the change in plain English", async () => {
    const id = await orderInProduction();
    const base = orderInput(E.input, { qty: 1500, start: "2026-12-01", deadline: "2027-01-20", threshold: 0.8 });
    const days = generateDemoLog(base, 4); // synthetic: Hub B weaving slower than plan
    for (const b of batches(days)) await postLogs(db, E.enterpriseId, id, b, WEB);
    expect(await code(computePromise(db, E.enterpriseId, (await createOrder(db, E.enterpriseId, newOrderBody(), WEB)).order.id, { kind: "repromise", clientEventId: randomUUID() }, WEB))).toBe("VALIDATION");

    const { promise } = await computePromise(db, E.enterpriseId, id, { kind: "repromise", clientEventId: randomUUID() }, WEB);
    const stored = await listLogs(db, E.enterpriseId, id);
    const re = fromLogs(base, toDayLogs(base, stored.stages, stored.packs));
    const direct = simulate(re.input, re.state);
    expect(promise.kind).toBe("repromise");
    expect(promise.loggedDays).toBe(4);
    expect(promise.pOnTime).toBe(direct.pOnTime);
    expect(promise.qSafe).toBe(direct.qSafe);
    expect(promise.state?.todayIndex).toBe(4);
    expect(promise.reason).toMatch(/^Re-promise from 4 logged working days up to/);
    expect(promise.reason).toMatch(/On-time chance (fell|rose|is unchanged)/);
    expect(promise.reason).toMatch(/Hub B weave is running at \d+% of plan/);
    const hist = await listPromises(db, E.enterpriseId, id);
    expect(hist.map((p) => p.kind)).toEqual(["repromise", "initial"]);
    expect(hist[1].detail).toBeNull();
    expect(promise.detail?.warnings ?? []).toEqual([]);
  });

  it("warns when a hub has no rows on a logged day (the engine counts it as no work)", async () => {
    const id = await orderInProduction();
    const row = { date: "2026-12-01", hubCode: "A", stageIndex: 0, present: 5, done: 30, rejected: 1, starved: false, materialUsable: 0, source: "web", clientEventId: randomUUID() };
    await postLogs(db, E.enterpriseId, id, { stages: [row], pack: null }, WEB);
    const { promise } = await computePromise(db, E.enterpriseId, id, { kind: "repromise", clientEventId: randomUUID() }, WEB);
    expect(promise.detail?.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/2026-12-01: no log from Hub B/), expect.stringMatching(/no log from Hub C/)]));
  });
});

describe("config", () => {
  it("validates with the engine before saving and logs the change", async () => {
    const cfg = await getConfig(db, E.enterpriseId);
    const bad = clone(cfg.input);
    bad.hubs[0].attendance = 1.5;
    bad.hubs[1].stages[0].rate = { min: 9, likely: 4, max: 5 };
    try { await putConfig(db, E.enterpriseId, { input: bad, meta: {} }, WEB); expect.unreachable(); } catch (e) {
      expect((e as ApiError).code).toBe("VALIDATION");
      const msgs = ((e as ApiError).details as { message: string }[]).map((d) => d.message).join(" ");
      expect(msgs).toMatch(/attendance/);
      expect(msgs).toMatch(/output needs/);
    }
    const twoHubs = clone(cfg.input); twoHubs.hubs.pop();
    expect(await code(putConfig(db, E.enterpriseId, { input: twoHubs, meta: {} }, WEB))).toBe("VALIDATION");
    expect(await code(putConfig(db, E.enterpriseId, { input: { hubs: "x" }, meta: {} }, WEB))).toBe("VALIDATION");
    expect(await code(putConfig(db, E.enterpriseId, { input: cfg.input, meta: { qty: { cls: "MADE_UP", source: "", confidence: "High" } } }, WEB))).toBe("VALIDATION");
    expect((await getConfig(db, E.enterpriseId)).input.hubs[0].attendance).toBe(cfg.input.hubs[0].attendance);

    const good = clone(cfg.input); good.hubs[0].attendance = 0.9;
    const saved = await putConfig(db, E.enterpriseId, { input: good, meta: { "hubs.0.attendance": { cls: "REPORTED", source: "Hub A register", confidence: "Medium" } } }, WEB);
    expect(saved.input.hubs[0].attendance).toBe(0.9);
    expect(saved.meta["hubs.0.attendance"].cls).toBe("REPORTED");
    expect((await listEvents(db, E.enterpriseId, null)).some((e) => e.type === "config.updated")).toBe(true);
    // the other enterprise's setup is untouched
    expect((await getConfig(db, OTHER.enterpriseId)).input.hubs[0].attendance).toBe(0.85);
    await putConfig(db, E.enterpriseId, { input: cfg.input, meta: cfg.meta }, WEB);
  });
});
