// Meta signs every webhook POST: X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body, keyed with the app secret>.
import { createHmac, timingSafeEqual } from "node:crypto";

export type SignatureCheck = "ok" | "missing_secret" | "missing_header" | "malformed" | "mismatch";

export function signBody(rawBody: string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/** Constant-time comparison over the raw request body. Never parse the JSON before this passes. */
export function checkSignature(rawBody: string, header: string | null, secret: string | undefined): SignatureCheck {
  if (!secret) return "missing_secret";
  if (!header) return "missing_header";
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return "malformed";
  const given = Buffer.from(m[1].toLowerCase(), "hex");
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  return given.length === expected.length && timingSafeEqual(given, expected) ? "ok" : "mismatch";
}

/** GET verification handshake: hub.mode=subscribe and hub.verify_token must match WHATSAPP_VERIFY_TOKEN. */
export function checkVerifyToken(mode: string | null, token: string | null, expected: string | undefined): boolean {
  if (mode !== "subscribe" || !token || !expected) return false;
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
