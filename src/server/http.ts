import { NextResponse } from "next/server";
import type { ZodType } from "zod";

export type ErrorCode = "VALIDATION" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "INTERNAL";
const STATUS: Record<ErrorCode, number> = { VALIDATION: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, INTERNAL: 500 };

/** Thrown inside handlers; converted to the standard error body by `handle`. */
export class ApiError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown) { super(message); }
}

export function ok<T>(data: T, status: 200 | 201 = 200, replay = false) {
  return NextResponse.json({ data }, { status, headers: replay ? { "Idempotent-Replay": "true" } : undefined });
}

export function fail(code: ErrorCode, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, ...(details === undefined ? {} : { details }) } }, { status: STATUS[code] });
}

/** Parses and validates a JSON body. Unknown or invalid input → ApiError VALIDATION. */
export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new ApiError("VALIDATION", "Request body must be valid JSON."); }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

/** Wraps a route handler: ApiError → its status; anything else → INTERNAL without leaking details. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof ApiError) return fail(e.code, e.message, e.details);
      console.error("[api] unexpected error", e instanceof Error ? e.message : e);
      return fail("INTERNAL", "Something went wrong. Please try again.");
    }
  };
}
