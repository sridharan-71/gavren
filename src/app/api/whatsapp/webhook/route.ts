import { NextResponse } from "next/server";
import { getDb } from "@/server/db/client";
import { fail, handle, ok } from "@/server/http";
import { checkSignature, checkVerifyToken } from "@/server/whatsapp/signature";
import { deliverReplies, handleInbound } from "@/server/whatsapp/inbound";
import { sendText } from "@/server/whatsapp/outbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Meta's subscription handshake. */
export const GET = handle(async (req: Request) => {
  const u = new URL(req.url);
  if (!checkVerifyToken(u.searchParams.get("hub.mode"), u.searchParams.get("hub.verify_token"), process.env.WHATSAPP_VERIFY_TOKEN))
    return fail("FORBIDDEN", "Verification failed.");
  return new NextResponse(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
});

/** Signed inbound messages. The signature is checked on the raw body before anything else. */
export const POST = handle(async (req: Request) => {
  const raw = await req.text();
  if (raw.length > 256_000) return fail("VALIDATION", "Payload too large.");
  const sig = checkSignature(raw, req.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET);
  if (sig !== "ok") return fail("UNAUTHORIZED", sig === "missing_secret" ? "Webhook is not configured." : "Invalid signature.");
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return fail("VALIDATION", "Body must be JSON."); }
  const db = await getDb();
  const result = await handleInbound(db, payload);
  await deliverReplies(db, result.replies, (to, body) => sendText(to, body));
  return ok({ received: result.received, duplicates: result.duplicates, ignored: result.ignored, replies: result.replies.length });
});
