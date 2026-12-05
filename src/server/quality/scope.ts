// Enterprise scoping helpers. Quality tables have no enterprise_id; every lookup joins through orders/hub.
import type { Db } from "@/server/db/client";
import { ApiError } from "@/server/http";
import { Uuid } from "@/contracts";
import type { DataOrigin, OrderStatus } from "@/contracts";

/** SQL: timestamptz column → ISO string in UTC. */
export const isoTs = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
/** SQL: date column → YYYY-MM-DD. */
export const isoDate = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`;

export interface OrderRow { id: string; status: OrderStatus; dataOrigin: DataOrigin; qty: number; deadline: string; buyerName: string; product: string }

/** Loads an order of this enterprise or throws NOT_FOUND (also for ids of other enterprises). */
export async function requireOrder(db: Db, enterpriseId: string, orderId: string): Promise<OrderRow> {
  if (!Uuid.safeParse(orderId).success) throw new ApiError("NOT_FOUND", "Order not found.");
  const r = (await db.query<OrderRow>(
    `select id, status, data_origin as "dataOrigin", qty, ${isoDate("deadline")} as deadline, buyer_name as "buyerName", product
       from orders where id = $1 and enterprise_id = $2`, [orderId, enterpriseId])).rows[0];
  if (!r) throw new ApiError("NOT_FOUND", "Order not found.");
  return r;
}

export async function requireHub(db: Db, enterpriseId: string, hubId: string) {
  const r = (await db.query<{ id: string; code: "A" | "B" | "C"; name: string }>(
    `select id, code, name from hub where id = $1 and enterprise_id = $2`, [hubId, enterpriseId])).rows[0];
  if (!r) throw new ApiError("VALIDATION", "Hub not found for this enterprise.", [{ path: "hubId", message: "Unknown hub" }]);
  return r;
}

/** Reads ?orderId= from a request URL and validates it. */
export function orderIdParam(req: Request): string {
  const v = new URL(req.url).searchParams.get("orderId");
  if (!v || !Uuid.safeParse(v).success) throw new ApiError("VALIDATION", "orderId query parameter is required.", [{ path: "orderId", message: "Must be a UUID" }]);
  return v;
}

/** Splits {orderId, ...rest} from a JSON body so the contract schema can validate the rest unchanged. */
export async function readOrderBody(req: Request): Promise<{ orderId: string; rest: unknown }> {
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new ApiError("VALIDATION", "Request body must be valid JSON."); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ApiError("VALIDATION", "Request body must be a JSON object.");
  const { orderId, ...rest } = raw as Record<string, unknown>;
  if (typeof orderId !== "string" || !Uuid.safeParse(orderId).success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", [{ path: "orderId", message: "Must be a UUID" }]);
  return { orderId, rest };
}

/** Validates an already-parsed value with a zod schema, using the standard VALIDATION error shape. */
export function validate<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new ApiError("VALIDATION", "Some fields are missing or invalid.", r.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })));
  return r.data;
}

export const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "23505";

/** Demo data stays labelled as synthetic; real orders get 'reported' for staff-entered quality records. */
export const originFor = (orderOrigin: DataOrigin): DataOrigin => (orderOrigin === "synthetic" ? "synthetic" : "reported");
