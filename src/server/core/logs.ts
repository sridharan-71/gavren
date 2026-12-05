// Daily production logs (per hub stage) and packing logs. Every row is idempotent on its clientEventId.
// A row for a (date, hub, stage) that already exists under another clientEventId is a correction:
// it replaces the old numbers, and the whole log is re-checked by the engine before anything is saved.
import { ApiError } from "@/server/http";
import type { Db } from "@/server/db/client";
import { NewLogBatch, type LogBatchResult, type PackLogRow, type StageLogRow } from "@/contracts";
import { validateLogs } from "@/engine/repromise";
import { appendEvent, num, requireOrderRow, todayIST, type Actor } from "./util";
import { getConfig, orderInput } from "./config";
import { hubIndex, LogShapeError, toDayLogs } from "./toDayLogs";

interface StageDbRow { id: string; order_id: string; log_date: string; hub_code: StageLogRow["hubCode"]; stage_index: number; present: number; done: number; rejected: number; starved: boolean; material_usable: number; source: StageLogRow["source"]; client_event_id: string }
interface PackDbRow { id: string; order_id: string; log_date: string; packed: number; source: PackLogRow["source"]; client_event_id: string }
const STAGE_COLS = `id, order_id, log_date::text as log_date, hub_code, stage_index, present, done, rejected, starved, material_usable, source, client_event_id`;
const PACK_COLS = `id, order_id, log_date::text as log_date, packed, source, client_event_id`;
const toStage = (r: StageDbRow): StageLogRow => ({
  id: r.id, orderId: r.order_id, date: r.log_date, hubCode: r.hub_code, stageIndex: num(r.stage_index), present: num(r.present), done: num(r.done),
  rejected: num(r.rejected), starved: r.starved, materialUsable: num(r.material_usable), source: r.source, clientEventId: r.client_event_id,
});
const toPack = (r: PackDbRow): PackLogRow => ({ id: r.id, orderId: r.order_id, date: r.log_date, packed: num(r.packed), source: r.source, clientEventId: r.client_event_id });

/** All rows for one order (no enterprise check: callers check the order first). */
export async function loadLogRows(db: Db, orderId: string): Promise<{ stages: StageLogRow[]; packs: PackLogRow[] }> {
  const s = await db.query<StageDbRow>(`select ${STAGE_COLS} from stage_log where order_id = $1 order by log_date, hub_code, stage_index`, [orderId]);
  const p = await db.query<PackDbRow>(`select ${PACK_COLS} from pack_log where order_id = $1 order by log_date`, [orderId]);
  return { stages: s.rows.map(toStage), packs: p.rows.map(toPack) };
}

export async function listLogs(db: Db, enterpriseId: string, orderId: string) {
  await requireOrderRow(db, enterpriseId, orderId);
  return loadLogRows(db, orderId);
}

const issues = (list: string[], path = "stages") => list.map((message) => ({ path, message }));

export async function postLogs(db: Db, enterpriseId: string, orderId: string, body: unknown, actor: Actor): Promise<LogBatchResult> {
  const p = NewLogBatch.safeParse(body);
  if (!p.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", p.error.issues.map((x) => ({ path: x.path.join("."), message: x.message })));
  const batch = p.data;
  const order = await requireOrderRow(db, enterpriseId, orderId);

  // ---- replays: a clientEventId already stored means "this row was already received"
  const ids = [...batch.stages.map((s) => s.clientEventId), ...(batch.pack ? [batch.pack.clientEventId] : [])];
  if (new Set(ids).size !== ids.length) throw new ApiError("VALIDATION", "Each row needs its own request id.");
  const seenStages = (await db.query<StageDbRow>(`select ${STAGE_COLS} from stage_log where client_event_id = any($1::uuid[])`, [ids])).rows;
  const seenPacks = (await db.query<PackDbRow>(`select ${PACK_COLS} from pack_log where client_event_id = any($1::uuid[])`, [ids])).rows;
  if ([...seenStages, ...seenPacks].some((r) => r.order_id !== orderId)) throw new ApiError("CONFLICT", "This request id was already used for another order.");
  const seen = new Set([...seenStages.map((r) => r.client_event_id), ...seenPacks.map((r) => r.client_event_id)]);
  const freshStages = batch.stages.filter((s) => !seen.has(s.clientEventId));
  const freshPack = batch.pack && !seen.has(batch.pack.clientEventId) ? batch.pack : null;
  if (!freshStages.length && !freshPack) {
    const byId = new Map(seenStages.map((r) => [r.client_event_id, toStage(r)]));
    return { stages: batch.stages.map((s) => byId.get(s.clientEventId)!), pack: seenPacks[0] ? toPack(seenPacks[0]) : null, replay: true, warnings: [] };
  }

  if (order.status !== "promised" && order.status !== "in_production")
    throw new ApiError("CONFLICT", order.status === "draft" ? "Promise the order before logging production." : `This order is ${order.status.replace("_", " ")}; logs are closed.`);

  const cfg = await getConfig(db, enterpriseId);
  const base = orderInput(cfg.input, order);
  const shape: string[] = [];
  const today = todayIST();
  for (const s of freshStages) {
    const hub = base.hubs[hubIndex(s.hubCode)];
    if (!hub) shape.push(`Hub ${s.hubCode} is not in the production setup.`);
    else if (s.stageIndex >= hub.stages.length) shape.push(`${hub.name} has only ${hub.stages.length} stages.`);
    if (s.date < order.start) shape.push(`${s.date}: before the order started (${order.start}).`);
    if (actor.source !== "seed" && s.date > today) shape.push(`${s.date}: a future day cannot be logged yet.`);
  }
  if (freshPack && actor.source !== "seed" && freshPack.date > today) shape.push(`${freshPack.date}: a future day cannot be logged yet.`);
  if (freshPack && freshPack.date < order.start) shape.push(`${freshPack.date}: before the order started (${order.start}).`);
  if (shape.length) throw new ApiError("VALIDATION", "Some rows cannot be logged.", issues([...new Set(shape)]));

  // ---- merge with what is stored, then let the engine check the whole log
  const stored = await loadLogRows(db, orderId);
  const key = (r: { date: string; hubCode: string; stageIndex: number }) => `${r.date}|${r.hubCode}|${r.stageIndex}`;
  const merged = new Map(stored.stages.map((r) => [key(r), r]));
  const corrected: string[] = [];
  for (const s of freshStages) {
    if (merged.has(key(s))) corrected.push(key(s));
    merged.set(key(s), { id: "", orderId, ...s });
  }
  const packs = new Map(stored.packs.map((r) => [r.date, r]));
  if (freshPack) { if (packs.has(freshPack.date)) corrected.push(`${freshPack.date}|pack`); packs.set(freshPack.date, { id: "", orderId, ...freshPack }); }
  let check;
  try { check = validateLogs(base, toDayLogs(base, [...merged.values()], [...packs.values()])); } catch (e) {
    if (e instanceof LogShapeError) throw new ApiError("VALIDATION", "Some rows cannot be logged.", issues(e.problems));
    throw e;
  }
  if (check.errors.length) throw new ApiError("VALIDATION", "These numbers are impossible, so nothing was saved.", issues(check.errors));

  return db.transaction(async (tx) => {
    const out: StageLogRow[] = [];
    for (const s of freshStages) {
      const r = await tx.query<StageDbRow>(
        `insert into stage_log(order_id, log_date, hub_code, stage_index, present, done, rejected, starved, material_usable, source, client_event_id)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         on conflict (order_id, log_date, hub_code, stage_index) do update set present = excluded.present, done = excluded.done,
           rejected = excluded.rejected, starved = excluded.starved, material_usable = excluded.material_usable, source = excluded.source,
           client_event_id = excluded.client_event_id, created_at = now()
         returning ${STAGE_COLS}`,
        [orderId, s.date, s.hubCode, s.stageIndex, s.present, s.done, s.rejected, s.starved, s.materialUsable, actor.source, s.clientEventId]);
      out.push(toStage(r.rows[0]));
    }
    let pack: PackLogRow | null = null;
    if (freshPack) {
      const r = await tx.query<PackDbRow>(
        `insert into pack_log(order_id, log_date, packed, source, client_event_id) values ($1,$2,$3,$4,$5)
         on conflict (order_id, log_date) do update set packed = excluded.packed, source = excluded.source, client_event_id = excluded.client_event_id, created_at = now()
         returning ${PACK_COLS}`, [orderId, freshPack.date, freshPack.packed, actor.source, freshPack.clientEventId]);
      pack = toPack(r.rows[0]);
    } else if (batch.pack) pack = seenPacks[0] ? toPack(seenPacks[0]) : null;
    const byId = new Map(seenStages.map((r) => [r.client_event_id, toStage(r)]));
    const stages = batch.stages.map((s) => byId.get(s.clientEventId) ?? out.find((o) => o.clientEventId === s.clientEventId)!);
    const dates = [...new Set([...freshStages.map((s) => s.date), ...(freshPack ? [freshPack.date] : [])])].sort();
    await appendEvent(tx, { enterpriseId, orderId, type: corrected.length ? "log.corrected" : "log.recorded",
      payload: { dates, stageRows: freshStages.length, packed: freshPack?.packed ?? null, corrected: corrected.length }, actor });
    return { stages, pack, replay: false, warnings: check.warnings };
  });
}


