// Inspection lots: the server plans (ISO 2859-1) and judges; lot + findings + event are written in one transaction.
import type { Db } from "@/server/db/client";
import type { Source } from "@/contracts";
import { ApiError } from "@/server/http";
import { judgeLot, planInspection } from "./aql";
import { isoTs, isUniqueViolation, originFor, requireHub, requireOrder } from "./scope";
import type { DefectCounts, InspectionPlanDetail, LotView, NewInspectionInput as NewInspection } from "./types";

type StoredPlan = InspectionPlanDetail & { judgement?: { reasons: string[] } };

interface LotRow {
  id: string; orderId: string; hubId: string; hubCode: string; hubName: string; plan: StoredPlan;
  result: LotView["result"]; inspectedAt: string | null; inspectorLabel: string; dataOrigin: LotView["dataOrigin"]; clientEventId: string;
}

const LOT_SELECT = `select l.id, l.order_id as "orderId", l.hub_id as "hubId", h.code as "hubCode", h.name as "hubName", l.plan, l.result,
  ${isoTs("l.inspected_at")} as "inspectedAt", l.inspector_label as "inspectorLabel", l.data_origin as "dataOrigin", l.client_event_id as "clientEventId"
  from inspection_lot l join orders o on o.id = l.order_id join hub h on h.id = l.hub_id`;

async function hydrate(db: Db, rows: LotRow[]): Promise<LotView[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const findings = (await db.query<{ id: string; lotId: string; specItemId: string; label: string; severity: "critical" | "major" | "minor"; count: number; note: string | null; photoId: string | null }>(
    `select f.id, f.lot_id as "lotId", f.spec_item_id as "specItemId", s.label, s.severity, f.count, f.note, f.photo_id as "photoId"
       from defect_finding f join spec_item s on s.id = f.spec_item_id where f.lot_id = any($1::uuid[]) order by f.created_at`, [ids])).rows;
  const photos = (await db.query<{ id: string; lotId: string }>(
    `select id, lot_id as "lotId" from inspection_photo where lot_id = any($1::uuid[]) order by created_at`, [ids])).rows;
  return rows.map((r) => {
    const { judgement, ...plan } = r.plan;
    const fs = findings.filter((f) => f.lotId === r.id).map((f) => ({ id: f.id, specItemId: f.specItemId, label: f.label, severity: f.severity, count: f.count, note: f.note, photoId: f.photoId }));
    const counts: DefectCounts = { critical: 0, major: 0, minor: 0 };
    for (const f of fs) counts[f.severity] += f.count;
    return { ...r, plan, reasons: judgement?.reasons ?? [], counts, findings: fs, photoIds: photos.filter((p) => p.lotId === r.id).map((p) => p.id) };
  });
}

export async function listInspections(db: Db, enterpriseId: string, orderId: string): Promise<LotView[]> {
  await requireOrder(db, enterpriseId, orderId);
  const rows = (await db.query<LotRow>(`${LOT_SELECT} where l.order_id = $1 and o.enterprise_id = $2 order by l.inspected_at desc nulls last, l.created_at desc`, [orderId, enterpriseId])).rows;
  return hydrate(db, rows);
}

export async function getInspection(db: Db, enterpriseId: string, lotId: string): Promise<LotView | null> {
  const rows = (await db.query<LotRow>(`${LOT_SELECT} where l.id = $1 and o.enterprise_id = $2`, [lotId, enterpriseId])).rows;
  return (await hydrate(db, rows))[0] ?? null;
}

async function findByEvent(db: Db, enterpriseId: string, orderId: string, clientEventId: string): Promise<LotView | null> {
  const r = (await db.query<{ id: string; orderId: string; enterpriseId: string }>(
    `select l.id, l.order_id as "orderId", o.enterprise_id as "enterpriseId" from inspection_lot l join orders o on o.id = l.order_id where l.client_event_id = $1`,
    [clientEventId])).rows[0];
  if (!r) return null;
  if (r.enterpriseId !== enterpriseId || r.orderId !== orderId) throw new ApiError("CONFLICT", "This clientEventId was already used for a different record.");
  return getInspection(db, enterpriseId, r.id);
}

export interface RecordOpts { source?: Source; now?: Date; actorLabel?: string }

/**
 * Records an inspected lot. Idempotent on clientEventId: a repeat returns the stored lot with replay=true.
 * Spec items in findings must belong to the same order and hub. Counts are defective pieces in the sample.
 */
export async function recordInspection(db: Db, enterpriseId: string, orderId: string, input: NewInspection, opts: RecordOpts = {}): Promise<{ lot: LotView; replay: boolean }> {
  const existing = await findByEvent(db, enterpriseId, orderId, input.clientEventId);
  if (existing) return { lot: existing, replay: true };
  try {
    const lotId = await db.transaction(async (tx) => {
      const order = await requireOrder(tx, enterpriseId, orderId);
      if (order.status === "cancelled") throw new ApiError("CONFLICT", "This order is cancelled.");
      const hub = await requireHub(tx, enterpriseId, input.hubId);

      let plan: InspectionPlanDetail;
      try { plan = planInspection(input.lotSize, { major: input.aql.major as 1 | 2.5 | 4, minor: input.aql.minor as 1 | 2.5 | 4 }); }
      catch (e) { throw new ApiError("VALIDATION", e instanceof Error ? e.message : "Invalid plan.", [{ path: "lotSize", message: "Out of range" }]); }

      const ids = input.findings.map((f) => f.specItemId);
      if (new Set(ids).size !== ids.length) throw new ApiError("VALIDATION", "Each spec item can appear only once in findings.", [{ path: "findings", message: "Duplicate specItemId" }]);
      const specs = ids.length ? (await tx.query<{ id: string; severity: keyof DefectCounts; hubId: string }>(
        `select id, severity, hub_id as "hubId" from spec_item where order_id = $1 and id = any($2::uuid[])`, [orderId, ids])).rows : [];
      const bad = input.findings.findIndex((f) => { const s = specs.find((x) => x.id === f.specItemId); return !s || s.hubId !== hub.id; });
      if (bad >= 0) throw new ApiError("VALIDATION", "A finding refers to a spec item that is not on this order for this hub.", [{ path: `findings.${bad}.specItemId`, message: "Unknown spec item" }]);

      const counts: DefectCounts = { critical: 0, major: 0, minor: 0 };
      for (const f of input.findings) counts[specs.find((s) => s.id === f.specItemId)!.severity] += f.count;
      let judgement;
      try { judgement = judgeLot(plan, counts); }
      catch (e) { throw new ApiError("VALIDATION", e instanceof Error ? e.message : "Invalid counts.", [{ path: "findings", message: "Counts exceed the sample" }]); }

      const now = opts.now ?? new Date();
      const stored: StoredPlan = { ...plan, judgement: { reasons: judgement.reasons } };
      const lot = (await tx.query<{ id: string }>(
        `insert into inspection_lot(order_id, hub_id, plan, result, inspected_at, inspector_label, data_origin, client_event_id)
         values ($1,$2,$3::jsonb,$4,$5,$6,$7,$8) returning id`,
        [orderId, hub.id, JSON.stringify(stored), judgement.result, now.toISOString(), input.inspectorLabel, originFor(order.dataOrigin), input.clientEventId])).rows[0];
      for (const f of input.findings) {
        await tx.query(`insert into defect_finding(lot_id, spec_item_id, count, note) values ($1,$2,$3,$4)`, [lot.id, f.specItemId, f.count, f.note ?? null]);
      }
      await tx.query(
        `insert into event_log(enterprise_id, order_id, type, payload, actor_label, source) values ($1,$2,'inspection.recorded',$3::jsonb,$4,$5)`,
        [enterpriseId, orderId, JSON.stringify({ lotId: lot.id, hubCode: hub.code, lotSize: plan.lotSize, sampleSize: plan.sampleSize, result: judgement.result, counts }),
          opts.actorLabel ?? input.inspectorLabel, opts.source ?? "web"]);
      return lot.id;
    });
    return { lot: (await getInspection(db, enterpriseId, lotId))!, replay: false };
  } catch (e) {
    if (isUniqueViolation(e)) {
      const again = await findByEvent(db, enterpriseId, orderId, input.clientEventId);
      if (again) return { lot: again, replay: true };
    }
    throw e;
  }
}
