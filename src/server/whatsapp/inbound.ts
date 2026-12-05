// Inbound WhatsApp messages → pending updates → confirmed changes.
// Only registered, active coordinators are heard. Nothing changes until the coordinator replies YES,
// and a confirmed change goes through the same core functions as the web app (source 'whatsapp').
import type { Db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { orderRef, type HubCode } from "@/contracts";
import { appendEvent, deriveUuid, todayIST, type Actor } from "@/server/core/util";
import { findOrderByRef } from "@/server/core/orders";
import { getConfig } from "@/server/core/config";
import { postLogs } from "@/server/core/logs";
import { decideAssignment } from "@/server/core/assignments";
import { hubIndex } from "@/server/core/toDayLogs";
import { HELP_TEXT, parseCommand } from "./grammar";
import { maskPhone } from "@/server/core/hubs";

export interface InboundMessage { id: string; from: string; text: string | null }
export interface Reply { to: string; body: string; enterpriseId: string }
export interface InboundResult { received: number; duplicates: number; ignored: number; replies: Reply[] }

const PENDING_MINUTES = 30;

/** Pulls text messages out of a Cloud API webhook payload. Unknown shapes yield nothing. */
export function extractMessages(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const e of entries) {
    const changes = (e as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const c of changes) {
      const msgs = (c as { value?: { messages?: unknown[] } })?.value?.messages;
      if (!Array.isArray(msgs)) continue;
      for (const m of msgs) {
        const mm = m as { id?: unknown; from?: unknown; type?: unknown; text?: { body?: unknown } };
        if (typeof mm.id !== "string" || typeof mm.from !== "string" || !/^\d{8,15}$/.test(mm.from)) continue;
        out.push({ id: mm.id.slice(0, 200), from: `+${mm.from}`, text: mm.type === "text" && typeof mm.text?.body === "string" ? mm.text.body.slice(0, 1000) : null });
      }
    }
  }
  return out;
}

interface Coord { id: string; enterprise_id: string; hub_id: string; code: HubCode; label: string }

type StageParsed = { orderId: string; ref: string; date: string; hubCode: HubCode; stageIndex: number; stageName: string; done: number; rejected: number; present: number; presentGiven: boolean; materialUsable: number };
type DecisionParsed = { orderId: string; ref: string; assignmentId: string; status: "accepted" | "declined"; reason: string | null };

export async function handleInbound(db: Db, payload: unknown, now = new Date()): Promise<InboundResult> {
  const res: InboundResult = { received: 0, duplicates: 0, ignored: 0, replies: [] };
  for (const m of extractMessages(payload)) {
    const ins = await db.query<{ wa_message_id: string }>(
      `insert into wa_inbound(wa_message_id, from_phone, body) values ($1,$2,$3) on conflict (wa_message_id) do nothing returning wa_message_id`, [m.id, m.from, m.text]);
    if (!ins.rows[0]) { res.duplicates++; continue; }
    res.received++;
    const coord = (await db.query<Coord>(
      `select c.id, c.enterprise_id, c.hub_id, h.code, c.label from coordinator c join hub h on h.id = c.hub_id where c.phone_e164 = $1 and c.active`, [m.from])).rows[0];
    if (!coord) { // not on the allowlist: store nothing else, say nothing
      await setStatus(db, m.id, "ignored"); res.ignored++; continue;
    }
    const reply = (body: string) => res.replies.push({ to: m.from, body, enterpriseId: coord.enterprise_id });
    const status = await handleOne(db, coord, m, reply, now);
    await setStatus(db, m.id, status);
  }
  return res;
}

const setStatus = (db: Db, id: string, s: "received" | "parsed" | "rejected" | "confirmed" | "ignored") =>
  db.query(`update wa_inbound set status = $2 where wa_message_id = $1`, [id, s]);

async function handleOne(db: Db, coord: Coord, m: InboundMessage, reply: (b: string) => void, now: Date): Promise<"parsed" | "rejected" | "confirmed" | "ignored"> {
  if (m.text === null) { reply(`Please send text. ${HELP_TEXT}`); return "rejected"; }
  const cmd = parseCommand(m.text);
  const actor: Actor = { label: coord.label, source: "whatsapp" };
  if (cmd.kind === "help") { reply(HELP_TEXT); return "parsed"; }
  if (cmd.kind === "error") { reply(`${cmd.message}\n\n${HELP_TEXT}`); return "rejected"; }

  if (cmd.kind === "yes" || cmd.kind === "no") {
    const p = (await db.query<{ id: string; kind: "stage_log" | "assignment_decision"; parsed: StageParsed | DecisionParsed }>(
      `select id, kind, parsed from pending_update where coordinator_id = $1 and status = 'pending' and expires_at > $2 order by created_at desc limit 1`,
      [coord.id, now.toISOString()])).rows[0];
    if (!p) { reply("Nothing is waiting for confirmation."); return "rejected"; }
    if (cmd.kind === "no") {
      await db.query(`update pending_update set status = 'cancelled' where id = $1`, [p.id]);
      reply("Cancelled. Nothing was changed.");
      return "parsed";
    }
    try {
      if (p.kind === "stage_log") {
        const s = p.parsed as StageParsed;
        await postLogs(db, coord.enterprise_id, s.orderId, { stages: [{
          date: s.date, hubCode: s.hubCode, stageIndex: s.stageIndex, present: s.present, done: s.done, rejected: s.rejected,
          starved: false, materialUsable: s.materialUsable, source: "whatsapp", clientEventId: deriveUuid(p.id, "stage"),
        }], pack: null }, actor);
        reply(`Saved: order ${s.ref}, Hub ${s.hubCode} ${s.stageName}, ${s.date}: done ${s.done}, rejected ${s.rejected}. Thank you.`);
      } else {
        const d = p.parsed as DecisionParsed;
        await decideAssignment(db, coord.enterprise_id, d.assignmentId, { status: d.status, reason: d.reason, source: "whatsapp" }, actor);
        reply(d.status === "accepted" ? `Accepted: order ${d.ref} for Hub ${coord.code}. Thank you.` : `Declined: order ${d.ref}. The office will be in touch.`);
      }
      await db.query(`update pending_update set status = 'confirmed' where id = $1`, [p.id]);
      return "confirmed";
    } catch (e) {
      await db.query(`update pending_update set status = 'cancelled' where id = $1`, [p.id]);
      if (e instanceof ApiError) {
        const details = Array.isArray(e.details) ? (e.details as { message: string }[]).slice(0, 3).map((x) => `- ${x.message}`).join("\n") : "";
        reply(`Not saved: ${e.message}${details ? "\n" + details : ""}`);
        return "rejected";
      }
      throw e;
    }
  }

  // ---- commands that create a pending update
  const order = await findOrderByRef(db, coord.enterprise_id, cmd.ref);
  if (!order) { reply(`No order found with reference ${cmd.ref}.`); return "rejected"; }
  const ref = orderRef(order.id);
  let kind: "stage_log" | "assignment_decision";
  let parsed: StageParsed | DecisionParsed;
  let summary: string;

  if (cmd.kind === "log") {
    if (cmd.hubCode !== coord.code) { reply(`You are registered for Hub ${coord.code}, not Hub ${cmd.hubCode}.`); return "rejected"; }
    const cfg = await getConfig(db, coord.enterprise_id);
    const hub = cfg.input.hubs[hubIndex(cmd.hubCode)];
    const stage = hub?.stages[cmd.stageIndex];
    if (!stage) { reply(`Hub ${coord.code} has ${hub?.stages.length ?? 0} stages (s1–s${hub?.stages.length ?? 0}).`); return "rejected"; }
    const team = stage.batchWeekdays?.length ? Math.max(1, stage.artisans) : stage.artisans + stage.trainees;
    const present = cmd.present ?? team;
    parsed = { orderId: order.id, ref, date: todayIST(now), hubCode: cmd.hubCode, stageIndex: cmd.stageIndex, stageName: stage.name, done: cmd.done, rejected: cmd.rejected,
      present, presentGiven: cmd.present !== null, materialUsable: cmd.materialUsable };
    kind = "stage_log";
    summary = `Order ${ref}, Hub ${cmd.hubCode} ${stage.name}, today (${parsed.date}): done ${cmd.done}, rejected ${cmd.rejected}, present ${present}${cmd.present === null ? " (not given, counted as the full team)" : ""}${cmd.materialUsable ? `, material received ${cmd.materialUsable}` : ""}.`;
  } else {
    const a = (await db.query<{ id: string; status: string; qty: number }>(
      `select id, status, qty from hub_assignment where order_id = $1 and hub_id = $2`, [order.id, coord.hub_id])).rows[0];
    if (!a) { reply(`Order ${ref} has no request for Hub ${coord.code} yet.`); return "rejected"; }
    if (a.status !== "proposed") { reply(`Hub ${coord.code} has already ${a.status} order ${ref}.`); return "rejected"; }
    kind = "assignment_decision";
    parsed = { orderId: order.id, ref, assignmentId: a.id, status: cmd.kind === "accept" ? "accepted" : "declined", reason: cmd.kind === "decline" ? cmd.reason : null };
    summary = cmd.kind === "accept" ? `Accept order ${ref}: Hub ${coord.code} makes ${a.qty}.` : `Decline order ${ref} for Hub ${coord.code}. Reason: ${cmd.reason}`;
  }

  await db.transaction(async (tx) => {
    await tx.query(`update pending_update set status = 'cancelled' where coordinator_id = $1 and status = 'pending'`, [coord.id]);
    await tx.query(`insert into pending_update(coordinator_id, kind, parsed, expires_at) values ($1,$2,$3::jsonb,$4)`,
      [coord.id, kind, JSON.stringify(parsed), new Date(now.getTime() + PENDING_MINUTES * 60_000).toISOString()]);
    await appendEvent(tx, { enterpriseId: coord.enterprise_id, orderId: order.id, type: "whatsapp.pending", payload: { kind, hub: coord.code }, actor: { label: coord.label, source: "whatsapp" } });
  });
  reply(`${summary}\nReply YES to confirm or NO to cancel (valid ${PENDING_MINUTES} minutes).`);
  return "parsed";
}

/** Sends replies (or records a no-op when the Cloud API is not configured). */
export async function deliverReplies(db: Db, replies: Reply[], send: (to: string, body: string) => Promise<{ sent: boolean; reason?: string }>) {
  for (const r of replies) {
    const s = await send(r.to, r.body);
    if (!s.sent) await appendEvent(db, { enterpriseId: r.enterpriseId, orderId: null, type: "whatsapp.outbound_skipped",
      payload: { to: maskPhone(r.to), reason: s.reason ?? "unknown", chars: r.body.length }, actor: { label: "GAVREN", source: "system" } });
  }
}
