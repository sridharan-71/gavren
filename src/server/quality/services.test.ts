import { describe, it, expect, afterAll } from "vitest";
import { createTestDb } from "@/server/db/testing";
import type { Db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import type { BuyerOrderView } from "@/contracts";
import { recordInspection, listInspections } from "./inspections";
import { createSpecItem, listSpecItems } from "./specItems";
import { savePhoto, getPhoto, getPhotoForOrder, sniffImage, validatePhoto, MAX_PHOTO_BYTES } from "./photos";
import { createShareLink, listShareLinks, resolveShareLink, revokeShareLink } from "./shareLinks";
import { buildBuyerView } from "./buyerView";
import { getDelivery, recordDelivery } from "./delivery";
import { reliabilityFor } from "./reliabilityRepo";
import { addSpec, insertOrder, insertPromise, PNG_1PX, setupEnterprise } from "./testHelpers";

const dbP = createTestDb();
afterAll(async () => (await dbP).close());
const uuid = () => crypto.randomUUID();
const code = async (p: Promise<unknown>) => { try { await p; return "OK"; } catch (e) { return e instanceof ApiError ? e.code : `THROW:${(e as Error).message}`; } };

describe("spec items", () => {
  it("creates and lists per order, scoped by enterprise", async () => {
    const db = await dbP;
    const a = await setupEnterprise(db, "SpecA"), b = await setupEnterprise(db, "SpecB");
    const s = await createSpecItem(db, a.enterpriseId, a.orderId, { hubId: a.hubs.A, label: "Rim chip", severity: "major", description: null });
    expect(s).toMatchObject({ orderId: a.orderId, hubId: a.hubs.A, label: "Rim chip", severity: "major" });
    const list = await listSpecItems(db, a.enterpriseId, a.orderId);
    expect(list.items.map((i) => i.id)).toEqual([s.id]);
    expect(list.hubs.map((h) => h.code)).toEqual(["A", "B", "C"]);
    expect(await code(listSpecItems(db, b.enterpriseId, a.orderId))).toBe("NOT_FOUND");
    expect(await code(createSpecItem(db, a.enterpriseId, a.orderId, { hubId: b.hubs.A, label: "x", severity: "minor", description: null }))).toBe("VALIDATION");
  });
});

describe("inspection service", () => {
  it("plans on the server, judges, stores lot + findings + event in one go, and is idempotent", async () => {
    const db = await dbP;
    const e = await setupEnterprise(db, "InspA");
    const major = await addSpec(db, e.orderId, e.hubs.A, "major"), minor = await addSpec(db, e.orderId, e.hubs.A, "minor");
    const input = { hubId: e.hubs.A, lotSize: 2000, aql: { major: 2.5 as const, minor: 4 as const }, findings: [{ specItemId: major, count: 7, note: null }, { specItemId: minor, count: 3, note: "edge" }], inspectorLabel: "Hub A check", clientEventId: uuid() };
    const first = await recordInspection(db, e.enterpriseId, e.orderId, input);
    expect(first.replay).toBe(false);
    expect(first.lot).toMatchObject({ result: "accepted", hubCode: "A", counts: { critical: 0, major: 7, minor: 3 }, dataOrigin: "synthetic" });
    expect(first.lot.plan).toMatchObject({ codeLetter: "K", sampleSize: 125, accept: { major: 7, minor: 10 } });
    expect(first.lot.reasons).toHaveLength(3);
    const again = await recordInspection(db, e.enterpriseId, e.orderId, { ...input, findings: [{ specItemId: major, count: 99, note: null }] });
    expect(again.replay).toBe(true);
    expect(again.lot.id).toBe(first.lot.id);
    expect((await db.query<{ c: number }>(`select count(*)::int c from inspection_lot where client_event_id = $1`, [input.clientEventId])).rows[0].c).toBe(1);
    expect((await db.query<{ c: number }>(`select count(*)::int c from event_log where enterprise_id = $1 and type = 'inspection.recorded'`, [e.enterpriseId])).rows[0].c).toBe(1);

    const rej = await recordInspection(db, e.enterpriseId, e.orderId, { ...input, findings: [{ specItemId: major, count: 8, note: null }], clientEventId: uuid() });
    expect(rej.lot.result).toBe("rejected");
    expect((await listInspections(db, e.enterpriseId, e.orderId)).length).toBe(2);
  });

  it("rolls back everything when a finding is invalid", async () => {
    const db = await dbP;
    const e = await setupEnterprise(db, "InspRollback");
    const onB = await addSpec(db, e.orderId, e.hubs.B, "major");
    const before = (await db.query<{ c: number }>(`select count(*)::int c from inspection_lot`)).rows[0].c;
    const base = { hubId: e.hubs.A, lotSize: 100, aql: { major: 2.5 as const, minor: 4 as const }, inspectorLabel: "x", clientEventId: uuid() };
    expect(await code(recordInspection(db, e.enterpriseId, e.orderId, { ...base, findings: [{ specItemId: onB, count: 1, note: null }] }))).toBe("VALIDATION");
    expect(await code(recordInspection(db, e.enterpriseId, e.orderId, { ...base, findings: [{ specItemId: uuid(), count: 1, note: null }] }))).toBe("VALIDATION");
    const ok = await addSpec(db, e.orderId, e.hubs.A, "minor");
    expect(await code(recordInspection(db, e.enterpriseId, e.orderId, { ...base, findings: [{ specItemId: ok, count: 21, note: null }] }))).toBe("VALIDATION"); // n = 20
    expect(await code(recordInspection(db, e.enterpriseId, e.orderId, { ...base, findings: [{ specItemId: ok, count: 1, note: null }, { specItemId: ok, count: 1, note: null }] }))).toBe("VALIDATION");
    expect((await db.query<{ c: number }>(`select count(*)::int c from inspection_lot`)).rows[0].c).toBe(before);
    // Fault injection on the real database: the event_log insert (last step) fails → lot and findings roll back.
    const failing = (inner: Db): Db => ({
      query: (sql, params) => (sql.includes("insert into event_log") ? Promise.reject(new Error("injected failure")) : inner.query(sql, params)),
      transaction: (fn) => inner.transaction((tx) => fn(failing(tx))),
      close: () => inner.close(),
    });
    expect(await code(recordInspection(failing(db), e.enterpriseId, e.orderId, { ...base, findings: [{ specItemId: ok, count: 1, note: null }] }))).toBe("THROW:injected failure");
    expect((await db.query<{ c: number }>(`select count(*)::int c from inspection_lot`)).rows[0].c).toBe(before);
    expect((await db.query<{ c: number }>(`select count(*)::int c from inspection_lot where client_event_id = $1`, [base.clientEventId])).rows[0].c).toBe(0);
    expect((await db.query<{ c: number }>(`select count(*)::int c from defect_finding f join inspection_lot l on l.id = f.lot_id where l.order_id = $1`, [e.orderId])).rows[0].c).toBe(0);
  });

  it("isolates enterprises: other enterprise's order/hub → NOT_FOUND/VALIDATION, reused event id → CONFLICT", async () => {
    const db = await dbP;
    const a = await setupEnterprise(db, "IsoA"), b = await setupEnterprise(db, "IsoB");
    const input = { hubId: a.hubs.A, lotSize: 50, aql: { major: 2.5 as const, minor: 4 as const }, findings: [], inspectorLabel: "x", clientEventId: uuid() };
    expect(await code(recordInspection(db, b.enterpriseId, a.orderId, { ...input, hubId: b.hubs.A }))).toBe("NOT_FOUND");
    expect(await code(recordInspection(db, a.enterpriseId, a.orderId, { ...input, hubId: b.hubs.A }))).toBe("VALIDATION");
    await recordInspection(db, a.enterpriseId, a.orderId, input);
    expect(await code(recordInspection(db, b.enterpriseId, b.orderId, { ...input, hubId: b.hubs.A }))).toBe("CONFLICT");
    expect(await listInspections(db, b.enterpriseId, b.orderId)).toEqual([]);
    expect(await code(listInspections(db, b.enterpriseId, a.orderId))).toBe("NOT_FOUND");
  });

  it("handles concurrent submissions with the same clientEventId", async () => {
    const db = await dbP;
    const e = await setupEnterprise(db, "InspConcurrent");
    const input = { hubId: e.hubs.C, lotSize: 300, aql: { major: 1 as const, minor: 2.5 as const }, findings: [], inspectorLabel: "x", clientEventId: uuid() };
    const [r1, r2] = await Promise.all([recordInspection(db, e.enterpriseId, e.orderId, input), recordInspection(db, e.enterpriseId, e.orderId, input)]);
    expect(r1.lot.id).toBe(r2.lot.id);
    expect([r1.replay, r2.replay].filter(Boolean).length).toBe(1);
  });
});

describe("photo validation and storage", () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
  const webp = Uint8Array.from([...Buffer.from("RIFF"), 1, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]);
  it("detects types by magic bytes", () => {
    expect(sniffImage(jpeg)).toBe("image/jpeg");
    expect(sniffImage(PNG_1PX)).toBe("image/png");
    expect(sniffImage(webp)).toBe("image/webp");
    expect(sniffImage(Uint8Array.from(Buffer.from("GIF89a....")))).toBeNull();
    expect(sniffImage(Uint8Array.from(Buffer.from("<svg xmlns=")))).toBeNull();
  });
  it("rejects empty, oversized, unknown and mislabelled files", () => {
    const err = (f: () => unknown) => { try { f(); return "OK"; } catch (e) { return (e as ApiError).code; } };
    expect(err(() => validatePhoto(new Uint8Array(0), "image/png"))).toBe("VALIDATION");
    const big = new Uint8Array(MAX_PHOTO_BYTES + 1); big.set(jpeg);
    expect(err(() => validatePhoto(big, "image/jpeg"))).toBe("VALIDATION");
    const max = new Uint8Array(MAX_PHOTO_BYTES); max.set(jpeg);
    expect(validatePhoto(max, "image/jpeg")).toBe("image/jpeg");
    expect(err(() => validatePhoto(Uint8Array.from(Buffer.from("%PDF-1.4")), "image/png"))).toBe("VALIDATION");
    expect(err(() => validatePhoto(PNG_1PX, "image/jpeg"))).toBe("VALIDATION");
    expect(validatePhoto(PNG_1PX, "")).toBe("image/png");
    expect(validatePhoto(jpeg, "image/jpg")).toBe("image/jpeg");
  });
  it("stores bytea, links a finding, and serves only within the enterprise / the linked order", async () => {
    const db = await dbP;
    const a = await setupEnterprise(db, "PhotoA"), b = await setupEnterprise(db, "PhotoB");
    const spec = await addSpec(db, a.orderId, a.hubs.A, "minor");
    const { lot } = await recordInspection(db, a.enterpriseId, a.orderId, { hubId: a.hubs.A, lotSize: 80, aql: { major: 2.5, minor: 4 }, findings: [{ specItemId: spec, count: 1, note: null }], inspectorLabel: "x", clientEventId: uuid() });
    const p = await savePhoto(db, a.enterpriseId, lot.id, PNG_1PX, "image/png", lot.findings[0].id);
    expect(p).toMatchObject({ mime: "image/png", sizeBytes: PNG_1PX.length });
    const got = await getPhoto(db, a.enterpriseId, p.id);
    expect(Buffer.from(got!.bytes).equals(Buffer.from(PNG_1PX))).toBe(true);
    expect(await getPhoto(db, b.enterpriseId, p.id)).toBeNull();
    expect(await getPhotoForOrder(db, b.orderId, p.id)).toBeNull();
    expect(await getPhotoForOrder(db, a.orderId, p.id)).not.toBeNull();
    expect(await code(savePhoto(db, b.enterpriseId, lot.id, PNG_1PX, "image/png"))).toBe("NOT_FOUND");
    expect(await code(savePhoto(db, a.enterpriseId, lot.id, PNG_1PX, "image/png", uuid()))).toBe("VALIDATION");
    const after = (await listInspections(db, a.enterpriseId, a.orderId))[0];
    expect(after.findings[0].photoId).toBe(p.id);
    expect(after.photoIds).toEqual([p.id]); // the failed upload with a bad findingId was rolled back
  });
});

describe("share-link lifecycle", () => {
  it("creates a 43-char base64url token, resolves until expiry or revoke", async () => {
    const db = await dbP;
    const a = await setupEnterprise(db, "LinkA"), b = await setupEnterprise(db, "LinkB");
    const now = new Date("2026-12-05T10:00:00Z");
    const link = await createShareLink(db, a.enterpriseId, a.orderId, 7, now);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link).toMatchObject({ orderId: a.orderId, expiresAt: "2026-12-12T10:00:00.000Z", revokedAt: null, active: true, path: `/b/${link.token}` });
    expect(await resolveShareLink(db, link.token, now)).toBe(a.orderId);
    expect(await resolveShareLink(db, link.token, new Date("2026-12-12T10:00:00Z"))).toBeNull(); // expired exactly at expiry
    expect(await resolveShareLink(db, link.token.slice(0, -1) + (link.token.endsWith("A") ? "B" : "A"), now)).toBeNull();
    expect(await resolveShareLink(db, "short", now)).toBeNull();
    expect(await code(revokeShareLink(db, b.enterpriseId, link.token, now))).toBe("NOT_FOUND");
    expect(await code(createShareLink(db, b.enterpriseId, a.orderId, 7, now))).toBe("NOT_FOUND");
    const revoked = await revokeShareLink(db, a.enterpriseId, link.token, now);
    expect(revoked).toMatchObject({ active: false, revokedAt: now.toISOString() });
    expect(await resolveShareLink(db, link.token, now)).toBeNull();
    expect(await buildBuyerView(db, link.token, now)).toBeNull();
    expect((await listShareLinks(db, a.enterpriseId, a.orderId, now)).map((l) => l.active)).toEqual([false]);
    expect(await listShareLinks(db, b.enterpriseId, b.orderId, now)).toEqual([]);
  });
});

describe("buyer view minimisation", () => {
  it("returns exactly the BuyerOrderView keys and nothing internal", async () => {
    const db = await dbP;
    const other = await setupEnterprise(db, "Rival Enterprise");
    await db.query(`update orders set buyer_name = 'Secret Rival Buyer' where id = $1`, [other.orderId]);
    const e = await setupEnterprise(db, "Kovai Crafts Collective");
    await db.query(`update orders set buyer_name = 'Private Buyer Name' where id = $1`, [e.orderId]);
    const otherOrder = await insertOrder(db, e.enterpriseId, { buyer: "Another Buyer Of Ours" });
    await insertPromise(db, otherOrder);
    await insertPromise(db, e.orderId, { kind: "repromise", pOnTime: 0.7, qSafe: 540, reason: "Hub B short of material", createdAt: new Date(Date.now() + 1000).toISOString() });
    await db.query(`insert into staff_user(enterprise_id, email, password_hash) values ($1,'ops@example.com','scrypt$x$y')`, [e.enterpriseId]);
    await db.query(`insert into coordinator(enterprise_id, hub_id, phone_e164, label) values ($1,$2,'+919876543210','Coordinator Meena')`, [e.enterpriseId, e.hubs.A]);
    const spec = await addSpec(db, e.orderId, e.hubs.A, "minor", "Internal spec label");
    const { lot } = await recordInspection(db, e.enterpriseId, e.orderId, { hubId: e.hubs.A, lotSize: 300, aql: { major: 2.5, minor: 4 }, findings: [{ specItemId: spec, count: 1, note: "internal note about Ravi" }], inspectorLabel: "Inspector Lakshmi", clientEventId: uuid() });
    const photo = await savePhoto(db, e.enterpriseId, lot.id, PNG_1PX, "image/png");
    const link = await createShareLink(db, e.enterpriseId, e.orderId, 14);
    const v = (await buildBuyerView(db, link.token))!;

    const keys: (keyof BuyerOrderView)[] = ["supplierName", "product", "qty", "deadline", "promise", "latestReason", "progress", "inspections", "dataOrigin"];
    expect(Object.keys(v).sort()).toEqual([...keys].sort());
    expect(Object.keys(v.promise!).sort()).toEqual(["p50", "p80", "pOnTime", "safeQty", "updatedAt"]);
    expect(Object.keys(v.progress).sort()).toEqual(["asOf", "byHub", "packed"]);
    for (const h of v.progress.byHub) expect(Object.keys(h).sort()).toEqual(["component", "madeGood", "name"]);
    for (const i of v.inspections) expect(Object.keys(i).sort()).toEqual(["hubName", "inspectedAt", "lotSize", "photoUrls", "result", "sampleSize"]);

    expect(v).toMatchObject({ supplierName: "Kovai Crafts Collective", product: "Gift kit", qty: 600, deadline: "2026-12-20", dataOrigin: "synthetic", latestReason: "Hub B short of material" });
    expect(v.promise).toMatchObject({ pOnTime: 0.7, safeQty: 500 /* 540 rounded down to the nearest 50, as on staff screens */, p50: "2026-12-15", p80: "2026-12-18" });
    // Logs: hub A last stage (index 1 of 2) good = (40-1)+(30-0) = 69; hub B stage 1 good = 15; packed 25.
    expect(v.progress).toEqual({ packed: 25, asOf: "2026-12-03", byHub: [{ name: "Hub A", component: "Coconut-shell bowl", madeGood: 69 }, { name: "Hub B", component: "Banana-fibre coaster set", madeGood: 15 }] });
    expect(v.inspections).toEqual([{ hubName: "Hub A", lotSize: 300, sampleSize: 50, result: "accepted", inspectedAt: expect.any(String), photoUrls: [`/api/b/${link.token}/photos/1`] }]);

    const json = JSON.stringify(v);
    for (const banned of ["Private Buyer Name", "Secret Rival Buyer", "Another Buyer Of Ours", "Rival Enterprise", "ops@example.com", "+919876543210", "Coordinator Meena",
      "Inspector Lakshmi", "internal note", "Internal spec label", e.enterpriseId, other.enterpriseId, e.orderId, otherOrder, photo.id, "cost", "price", "wage", "email", "phone", "enterprise", "buyerName", "inputs", "seed"]) {
      expect(json.toLowerCase(), banned).not.toContain(banned.toLowerCase());
    }
  });
});

describe("delivery", () => {
  it("records, corrects, marks the order delivered in the same transaction, and is scoped", async () => {
    const db = await dbP;
    const a = await setupEnterprise(db, "DelA"), b = await setupEnterprise(db, "DelB");
    expect(await getDelivery(db, a.enterpriseId, a.orderId)).toBeNull();
    const d = await recordDelivery(db, a.enterpriseId, a.orderId, { deliveredOn: "2026-12-19", qtyDelivered: 600, buyerRejects: 3 });
    expect(d).toEqual({ orderId: a.orderId, deliveredOn: "2026-12-19", qtyDelivered: 600, buyerRejects: 3, dataOrigin: "synthetic" });
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [a.orderId])).rows[0].status).toBe("delivered");
    const d2 = await recordDelivery(db, a.enterpriseId, a.orderId, { deliveredOn: "2026-12-21", qtyDelivered: 590, buyerRejects: 0 });
    expect(d2.deliveredOn).toBe("2026-12-21");
    expect(await code(recordDelivery(db, b.enterpriseId, a.orderId, { deliveredOn: "2026-12-19", qtyDelivered: 1, buyerRejects: 0 }))).toBe("NOT_FOUND");
    // DB check (rejects ≤ delivered) fails → order status must stay unchanged (rollback).
    expect(await code(recordDelivery(db, b.enterpriseId, b.orderId, { deliveredOn: "2026-12-19", qtyDelivered: 1, buyerRejects: 5 }))).toMatch(/THROW/);
    expect((await db.query<{ status: string }>(`select status from orders where id = $1`, [b.orderId])).rows[0].status).toBe("in_production");
    const reported = await insertOrder(db, b.enterpriseId, { origin: "reported", status: "promised" });
    expect((await recordDelivery(db, b.enterpriseId, reported, { deliveredOn: "2026-12-01", qtyDelivered: 10, buyerRejects: 0 })).dataOrigin).toBe("reported");
    const draft = await insertOrder(db, b.enterpriseId, { status: "draft" });
    expect(await code(recordDelivery(db, b.enterpriseId, draft, { deliveredOn: "2026-12-01", qtyDelivered: 10, buyerRejects: 0 }))).toBe("CONFLICT");
  });
});

describe("reliability from the database", () => {
  it("builds records from promised orders, using the initial promise and closed deliveries", async () => {
    const db = await dbP;
    const e = await setupEnterprise(db, "RelA");
    await insertPromise(db, e.orderId, { kind: "repromise", pOnTime: 0.2, createdAt: new Date(Date.now() + 5000).toISOString() });
    const spec = await addSpec(db, e.orderId, e.hubs.A, "minor");
    await recordInspection(db, e.enterpriseId, e.orderId, { hubId: e.hubs.A, lotSize: 600, aql: { major: 2.5, minor: 4 }, findings: [{ specItemId: spec, count: 4, note: null }], inspectorLabel: "x", clientEventId: uuid() });
    await recordDelivery(db, e.enterpriseId, e.orderId, { deliveredOn: "2026-12-20", qtyDelivered: 600, buyerRejects: 0 });
    const late = await insertOrder(db, e.enterpriseId, { deadline: "2026-11-20", status: "delivered" });
    await insertPromise(db, late, { pOnTime: 0.6 });
    await db.query(`insert into delivery(order_id, delivered_on, qty_delivered, data_origin) values ($1,'2026-11-22',600,'synthetic')`, [late]);
    const open = await insertOrder(db, e.enterpriseId, { status: "promised" });
    await insertPromise(db, open, { pOnTime: 0.9 });
    await insertOrder(db, e.enterpriseId, { status: "draft" }); // no promise → excluded
    const { records, summary } = await reliabilityFor(db, e.enterpriseId);
    expect(records).toHaveLength(3);
    const r = records.find((x) => x.orderId === e.orderId)!;
    expect(r).toMatchObject({ promisedPOnTime: 0.85, onTime: true, unitsInspected: 80, defectsFound: 4 });
    expect(records.find((x) => x.orderId === late)!.onTime).toBe(false);
    expect(records.find((x) => x.orderId === open)!.onTime).toBeNull();
    expect(summary).toMatchObject({ orders: 3, closed: 2, brier: null, synthetic: true, onTime: { rate: 0.5 } });
    expect(summary.defects.rate).toBeCloseTo(4 / 80, 10);
  });
});
