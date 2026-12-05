// Outbound WhatsApp text via the Cloud API. Only when WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN are set;
// otherwise nothing is sent and the caller records a no-op.
export interface SendResult { sent: boolean; reason?: string }

export async function sendText(to: string, body: string, env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): Promise<SendResult> {
  const id = env.WHATSAPP_PHONE_NUMBER_ID, token = env.WHATSAPP_ACCESS_TOKEN;
  if (!id || !token) return { sent: false, reason: "not_configured" };
  try {
    const r = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(id)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to: to.replace(/^\+/, ""), type: "text", text: { body: body.slice(0, 4000) } }),
      signal: AbortSignal.timeout(8000),
    });
    return r.ok ? { sent: true } : { sent: false, reason: `http_${r.status}` };
  } catch {
    return { sent: false, reason: "network" };
  }
}
