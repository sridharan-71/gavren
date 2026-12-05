// End-to-end lifecycle check against a running server with the demo seed loaded.
// Usage: npm run build && npm run db:seed && npm start   (another terminal:)  npm run test:e2e
// Creates a throwaway test order in the demo enterprise; run it on a scratch database, not before a demo.
import { randomUUID } from "node:crypto";
const B = process.env.BASE_URL ?? "http://127.0.0.1:3000";
const EMAIL = process.env.E2E_EMAIL ?? "demo@gavren.local", PASSWORD = process.env.E2E_PASSWORD ?? "gavren-demo"; let cookie = ""; const out = [];
const check = (name, cond, extra = "") => { out.push(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`); };
async function call(method, path, body, opts = {}) {
  const h = { ...(cookie ? { cookie } : {}), ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(opts.headers || {}) };
  const r = await fetch(B + path, { method, headers: h, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined, redirect: "manual" });
  const sc = r.headers.get("set-cookie"); if (sc && path === "/api/auth/login") cookie = sc.split(";")[0];
  const ct = r.headers.get("content-type") || ""; const j = ct.includes("json") ? await r.json() : await r.text();
  return { s: r.status, j, h: r.headers };
}
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

let r = await call("GET", "/api/orders");
const demo = r.s === 200; // public demo mode: no sign-in
if (demo) {
  check("demo mode: app opens without sign-in", true);
} else {
  check("orders API needs sign-in", r.s === 401);
  r = await call("POST", "/api/auth/login", { email: EMAIL, password: "wrong-password" }); check("wrong password rejected", r.s === 401);
  r = await call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD }); check("sign in", r.s === 200);
}

// 1 order
const cid = randomUUID();
const ord = { buyerName: "Demo buyer (synthetic)", product: "Festive gift kit", qty: 600, start: today, deadline: addDays(today, 24), threshold: 0.8, clientEventId: cid };
r = await call("POST", "/api/orders", ord); check("1 create order", r.s === 201, r.s + ""); const id = r.j.data?.id ?? r.j.data?.order?.id;
r = await call("POST", "/api/orders", ord); check("1 create order replay is idempotent", r.s === 200 && r.h.get("idempotent-replay") === "true");
r = await call("POST", "/api/orders", { ...ord, clientEventId: randomUUID(), deadline: addDays(today, -1) }); check("1 invalid order rejected with details", r.s === 400 && !!r.j.error?.details);

// 2 feasibility
r = await call("POST", `/api/orders/${id}/promises`, { kind: "initial", clientEventId: randomUUID() });
const p = r.j.data; check("2 server-side promise", r.s === 201 && typeof p?.pOnTime === "number", p ? `P(on time)=${p.pOnTime.toFixed(2)} Q_safe=${p.qSafe} P80=${p.p80} decision=${p.decision}` : JSON.stringify(r.j).slice(0,200));
r = await call("PATCH", `/api/orders/${id}`, { status: "promised" }); check("2 mark promised", r.s === 200, JSON.stringify(r.j).slice(0,150));

// 3 allocation
const hubs = (await call("GET", "/api/hubs")).j.data; const hubList = Array.isArray(hubs) ? hubs : hubs.hubs;
r = await call("POST", `/api/orders/${id}/assignments`, { items: hubList.map((h) => ({ hubId: h.id, qty: 600 })), clientEventId: randomUUID() });
check("3 allocate to hubs A/B/C", r.s === 201, r.s + " " + JSON.stringify(r.j).slice(0, 120));
const asg = (await call("GET", `/api/orders/${id}`)).j.data; const assigns = asg.assignments;
// 4 accept/decline
const b = assigns.find((a) => a.hubCode === "B");
r = await call("POST", `/api/assignments/${b.id}/decision`, { status: "declined", reason: null, source: "web" }); check("4 decline without reason rejected", r.s === 400);
r = await call("POST", `/api/assignments/${b.id}/decision`, { status: "declined", reason: "Festival week, half the team away", source: "web" }); check("4 decline with reason", r.s === 200);
r = await call("POST", `/api/orders/${id}/assignments`, { items: [{ hubId: b.hubId, qty: 600 }], clientEventId: randomUUID() }); check("4 re-ask declined hub", r.s === 201 || r.s === 200, r.s + " " + JSON.stringify(r.j).slice(0,150));
const asg2 = (await call("GET", `/api/orders/${id}`)).j.data.assignments;
for (const a of asg2.filter((x) => x.status === "proposed")) { r = await call("POST", `/api/assignments/${a.id}/decision`, { status: "accepted", reason: null, source: "web" }); }
const o2 = (await call("GET", `/api/orders/${id}`)).j.data; check("4 all hubs accepted → in production", (o2.order?.status ?? o2.status) === "in_production", o2.order?.status ?? o2.status);

// 5 daily log
const cfg = (await call("GET", "/api/config")).j.data.input;
const stages = []; cfg.hubs.forEach((h, hi) => h.stages.forEach((s, si) => stages.push({ date: today, hubCode: ["A","B","C"][hi], stageIndex: si, present: s.artisans + s.trainees, done: 25 - si, rejected: 1, starved: false, materialUsable: 500, source: "web", clientEventId: randomUUID() })));
const batch = { stages, pack: { date: today, packed: 0, source: "web", clientEventId: randomUUID() } };
r = await call("POST", `/api/orders/${id}/logs`, batch); check("5 daily log saved", r.s === 201, r.s + " " + JSON.stringify(r.j).slice(0, 200));
r = await call("POST", `/api/orders/${id}/logs`, batch); check("5 same log again is idempotent", r.s === 200 && r.h.get("idempotent-replay") === "true");
r = await call("POST", `/api/orders/${id}/logs`, { stages: [{ ...stages[0], done: 2, rejected: 9, clientEventId: randomUUID() }], pack: null }); check("5 rejected > done refused", r.s === 400);

// 6 forecast update
r = await call("POST", `/api/orders/${id}/promises`, { kind: "repromise", clientEventId: randomUUID() });
check("6 re-promise from logs", r.s === 201 && !!r.j.data?.reason, r.j.data ? `P(on time)=${r.j.data.pOnTime.toFixed(2)}; reason: ${r.j.data.reason}` : JSON.stringify(r.j).slice(0,200));

// 7 quality
const hubA = hubList.find((h) => h.code === "A");
r = await call("POST", "/api/spec-items", { orderId: id, hubId: hubA.id, label: "Crack in shell", severity: "critical", description: null }); const crit = r.j.data?.id ?? r.j.data?.item?.id;
r = await call("POST", "/api/spec-items", { orderId: id, hubId: hubA.id, label: "Rim not smooth", severity: "minor", description: null }); const minor = r.j.data?.id ?? r.j.data?.item?.id;
check("7 spec items", !!crit && !!minor);
r = await call("POST", "/api/inspections", { orderId: id, hubId: hubA.id, lotSize: 2000, aql: { major: 2.5, minor: 4 }, findings: [{ specItemId: crit, count: 0, note: null }, { specItemId: minor, count: 3, note: null }], inspectorLabel: "Hub A QC", clientEventId: randomUUID() });
const lot = r.j.data; const plan = lot?.plan ?? lot?.lot?.plan;
check("7 inspection planned + judged (ISO 2859-1 level II)", r.s === 201, plan ? `lot 2000 → letter ${plan.codeLetter}, n=${plan.sampleSize}, minor Ac/Re ${plan.accept.minor}/${plan.reject.minor}, result ${lot.result ?? lot.lot?.result}` : JSON.stringify(r.j).slice(0,200));
const lotId = lot?.id ?? lot?.lot?.id;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const fd = new FormData(); fd.append("file", new Blob([png], { type: "image/png" }), "evidence.png");
r = await call("POST", `/api/inspections/${lotId}/photos`, fd); check("7 photo evidence uploaded", r.s === 201, r.s + "");
const fd2 = new FormData(); fd2.append("file", new Blob([Buffer.from("GIF89a....")], { type: "image/png" }), "x.png");
r = await call("POST", `/api/inspections/${lotId}/photos`, fd2); check("7 fake image refused", r.s === 400);

// share link before delivery (buyer sees progress)
r = await call("POST", "/api/share-links", { orderId: id, days: 7 }); const token = r.j.data?.token; check("9 share link created", r.s === 201 && token?.length >= 40);
const saved = cookie; cookie = "";
r = await call("GET", `/api/b/${token}`); const view = r.j.data;
const keys = Object.keys(view || {}).sort().join(",");
check("9 buyer view: only contract fields", keys === "dataOrigin,deadline,inspections,latestReason,product,progress,promise,qty,supplierName", keys);
const js = JSON.stringify(view); check("9 buyer view: no buyer name, emails, phones, internal ids", !js.includes("Demo buyer") && !js.includes("@") && !/\+\d{8,}/.test(js) && !js.includes(id) && !/cost|price|wage/i.test(js));
r = await call("GET", `/b/${token}`); check("9 buyer page renders without sign-in", r.s === 200 && String(r.j).includes("noindex"));
const photoUrl = view?.inspections?.flatMap((i) => i.photoUrls)[0];
r = await call("GET", photoUrl); check("9 buyer can see the evidence photo (URL has no database id)", r.s === 200 && /\/photos\/\d+$/.test(photoUrl), photoUrl);
cookie = saved;

// 8 delivery + reliability
r = await call("PUT", "/api/delivery", { orderId: id, deliveredOn: today, qtyDelivered: 600, buyerRejects: 2 }); check("8 delivery recorded", r.s === 200, r.s + "");
r = await call("GET", "/api/reliability"); const s = r.j.data?.summary;
check("8 reliability summary", r.s === 200 && s?.closed >= 5, s ? `closed ${s.closed}, on-time ${(s.onTime.rate*100).toFixed(0)}% (Wilson 95% ${s.onTime.wilson95.map((x)=>(x*100).toFixed(0)).join("–")}%), Brier ${s.brier?.toFixed(3)}, synthetic ${s.synthetic}` : "");

// revoke
r = await call("DELETE", `/api/share-links/${token}`); cookie = "";
r = await call("GET", `/b/${token}`); check("9 revoked link → 404", r.s === 404);
r = await call("GET", `/api/b/not-a-real-token-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`); check("9 unknown token → 404", r.s === 404);

// WhatsApp boundary
const raw = JSON.stringify({ entry: [] });
r = await call("POST", "/api/whatsapp/webhook", JSON.parse(raw), { headers: { "x-hub-signature-256": "sha256=deadbeef" } }); check("WhatsApp webhook bad signature → 401", r.s === 401);
r = await call("GET", "/"); if (demo) check("demo mode: home page opens for a signed-out visitor", r.s === 200); else check("staff home redirects to login when signed out", r.s === 307 || r.s === 302);
console.log(out.join("\n")); console.log(`\n${out.filter((l) => l.startsWith("PASS")).length}/${out.length} checks passed`);
