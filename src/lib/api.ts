"use client";
// Browser → API calls. Every response is { data } or { error: { code, message, details? } }.

export interface FieldIssue { path: string; message: string }
export class ApiCallError extends Error {
  constructor(public code: string, message: string, public details: FieldIssue[] = [], public status = 0) { super(message); }
  /** Messages for one field path (e.g. "deadline"), or all messages when no path is given. */
  for(path?: string): string[] { return this.details.filter((d) => path === undefined || d.path === path || d.path.startsWith(`${path}.`)).map((d) => d.message); }
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<{ data: T; replay: boolean }> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: opts.body === undefined ? undefined : { "content-type": "application/json" },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: "no-store",
    });
  } catch {
    throw new ApiCallError("NETWORK", "No connection. Check the network and try again; nothing was lost.");
  }
  const j = await r.json().catch(() => null);
  if (r.status === 401 && typeof window !== "undefined" && !path.startsWith("/api/auth/login")) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
  }
  if (!r.ok || !j || !("data" in j)) {
    const e = j?.error ?? {};
    throw new ApiCallError(e.code ?? "INTERNAL", e.message ?? "Something went wrong. Please try again.", Array.isArray(e.details) ? e.details : [], r.status);
  }
  return { data: j.data as T, replay: r.headers.get("Idempotent-Replay") === "true" };
}

/** A request id that stays the same across retries of one form submission. */
export const newId = () => crypto.randomUUID();
