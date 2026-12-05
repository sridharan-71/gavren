// Small fetch helper for the quality screens. Responses are {data} or {error:{code,message,details}}.
export class ClientApiError extends Error {
  constructor(public code: string, message: string, public details?: { path: string; message: string }[]) { super(message); }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json", ...init?.headers } : init?.headers });
  let body: { data?: T; error?: { code: string; message: string; details?: { path: string; message: string }[] } } = {};
  try { body = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || body.error) throw new ClientApiError(body.error?.code ?? "INTERNAL", body.error?.message ?? `Request failed (${res.status}).`, body.error?.details);
  return body.data as T;
}

export const errText = (e: unknown) => {
  if (e instanceof ClientApiError) {
    if (e.code === "UNAUTHORIZED") return "Please sign in again.";
    const d = e.details?.slice(0, 3).map((x) => x.message).join("; ");
    return d ? `${e.message} (${d})` : e.message;
  }
  return "Could not reach the server. Check the connection and try again.";
};

export const pct = (v: number | null | undefined, digits = 0) => (v === null || v === undefined ? "—" : `${(v * 100).toFixed(digits)}%`);
export const fmtDateTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const fmtDay = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
