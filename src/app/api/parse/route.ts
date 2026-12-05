// Optional language-model order parsing. The only model call in GAVREN. If no API key is set, or the call fails,
// the client falls back to rules and the manual form. The engine never depends on this.
import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { getSession } from "@/server/auth/session";

export const runtime = "nodejs";

const Body = z.object({ text: z.string().min(1).max(4000), today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });
const Out = z.object({ qty: z.number().int().positive().nullable(), deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), customer: z.string().nullable() });
const cache = new Map<string, z.infer<typeof Out>>(); // in-memory; the DB LlmCache table replaces this later

export async function POST(req: Request) {
  // Signed-in staff only: this route can call a paid external API.
  if (!(await getSession())) return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Please sign in." } }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ disabled: true });
  const hash = createHash("sha256").update(parsed.data.text + parsed.data.today).digest("hex");
  if (cache.has(hash)) return NextResponse.json({ ...cache.get(hash), cached: true });
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5",
        max_tokens: 200,
        system: `Extract a bulk order from the buyer's message. Today is ${parsed.data.today}. Reply with JSON only: {"qty": integer or null, "deadline": "YYYY-MM-DD" or null, "customer": string or null}. Never guess a value that is not in the message.`,
        messages: [{ role: "user", content: parsed.data.text }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    const j = await r.json();
    const txt: string = j?.content?.[0]?.text ?? "";
    const out = Out.parse(JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1)));
    cache.set(hash, out);
    return NextResponse.json(out);
  } catch {
    return NextResponse.json({ error: "ai-failed" }, { status: 502 });
  }
}
