// GAVREN shared contracts v1.2. Owner: Session A. Changes need coordinator approval.
import { z } from "zod";
import type { ActualState, EngineInput, Meta } from "@/engine/types";
import type { DayLog } from "@/engine/repromise";

// ---------- enums ----------
export const DataOrigin = z.enum(["synthetic", "assumed", "reported", "observed"]);
export type DataOrigin = z.infer<typeof DataOrigin>;
export const OrderStatus = z.enum(["draft", "promised", "in_production", "delivered", "cancelled"]);
export type OrderStatus = z.infer<typeof OrderStatus>;
export const AssignmentStatus = z.enum(["proposed", "accepted", "declined"]);
export type AssignmentStatus = z.infer<typeof AssignmentStatus>;
export const Source = z.enum(["web", "whatsapp", "seed"]);
export type Source = z.infer<typeof Source>;
export const Severity = z.enum(["critical", "major", "minor"]);
export type Severity = z.infer<typeof Severity>;
export const LotResult = z.enum(["pending", "accepted", "rejected"]);
export type LotResult = z.infer<typeof LotResult>;
export const HubCode = z.enum(["A", "B", "C"]);
export type HubCode = z.infer<typeof HubCode>;

export const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const Uuid = z.uuid();

// ---------- core (A) ----------
export interface Hub { id: string; code: HubCode; name: string; component: string; dataOrigin: DataOrigin }

export interface EngineConfig { enterpriseId: string; input: EngineInput; meta: Record<string, Meta>; updatedAt: string }

export interface Order {
  id: string; buyerName: string; product: string; qty: number;
  start: string; deadline: string; threshold: number;
  status: OrderStatus; dataOrigin: DataOrigin; createdAt: string;
}
export const NewOrder = z.object({
  buyerName: z.string().trim().min(1, "Enter the buyer's name").max(120, "Keep the buyer name under 120 characters"),
  product: z.string().trim().min(1, "Enter the product").max(160, "Keep the product under 160 characters"),
  qty: z.number({ error: "Enter a quantity" }).int("Use a whole number of kits").min(1, "Quantity must be at least 1").max(100000, "Quantity must be at most 100,000"),
  start: IsoDate, deadline: IsoDate,
  threshold: z.number().min(0.5).max(0.99),
  clientEventId: Uuid,
}).strict().refine((v) => v.deadline > v.start, { message: "Deadline must be after the start date", path: ["deadline"] });
export type NewOrder = z.infer<typeof NewOrder>;

/** Allowed status moves. Anything else → CONFLICT. */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ["promised", "cancelled"],
  promised: ["in_production", "cancelled"],
  in_production: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
};
export const UpdateOrderStatus = z.object({ status: OrderStatus }).strict();

/** Short human reference for an order: first 6 hex characters of its id (used in WhatsApp messages). */
export const orderRef = (id: string) => id.replace(/-/g, "").slice(0, 6).toLowerCase();

export interface OrderSummary extends Order {
  ref: string;
  latestPromise: Pick<PromiseSnapshot, "id" | "kind" | "decision" | "offerLabel" | "pOnTime" | "qSafe" | "p50" | "p80" | "createdAt" | "reason"> | null;
  assignments: { proposed: number; accepted: number; declined: number };
  packed: number;
  lastLogDate: string | null;
}

export interface PromiseSnapshot {
  id: string; orderId: string; kind: "initial" | "repromise";
  decision: "commit" | "counter" | "decline"; offerLabel: string;
  pOnTime: number; qSafe: number; p50: string | null; p80: string | null;
  seed: number; runs: number; inputs: EngineInput; levers: string[]; loggedDays: number;
  reason: string | null; createdAt: string;
}
/**
 * Request to compute a promise. The server runs the engine itself (inputs = enterprise engine_config
 * with the order's qty/start/deadline/threshold, plus logged actuals for a re-promise) and stores the
 * result, so the stored numbers cannot be supplied or altered by the browser.
 */
export const NewPromiseSnapshot = z.object({
  kind: z.enum(["initial", "repromise"]),
  clientEventId: Uuid,
  /** Fix-ladder lever ids (from standardLevers) to include in the plan. */
  levers: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
}).strict();
export type NewPromiseSnapshot = z.infer<typeof NewPromiseSnapshot>;

/** Engine output stored beside a snapshot so the UI can draw it without re-running the engine. */
export interface PromiseDetail {
  days: string[]; deadlineIndex: number;
  deterministic: { kitsByDeadline: number; finishDate: string | null };
  bottleneck: Record<string, number>;
  kitsByDeadline: number[];
  mcStdErr: number;
  curves: { p10: number[]; p20: number[]; p50: number[]; p80: number[]; p90: number[]; det: number[] };
  runtimeMs: number;
  todayIndex: number;
  learned?: { hub: string; stage: string; prior: number; observed: number | null; blended: number; weight: number; nObs: number }[];
  attendance?: { hub: string; prior: number; observed: number | null; blended: number }[];
  warnings?: string[];
}
/** A snapshot with its stored engine output and frozen actuals (re-promise only). */
export interface PromiseWithDetail extends PromiseSnapshot { detail: PromiseDetail | null; state: ActualState | null }

export interface HubAssignment {
  id: string; orderId: string; hubId: string; hubCode: HubCode; qty: number;
  status: AssignmentStatus; reason: string | null; decidedAt: string | null; source: Source | null;
}
export const ProposeAssignments = z.object({
  items: z.array(z.object({ hubId: Uuid, qty: z.number().int().min(1).max(100000) }).strict()).min(1).max(3),
  clientEventId: Uuid,
}).strict();
export interface AllocationSuggestion {
  hubId: string; hubCode: HubCode; hubName: string; component: string;
  qty: number;
  /** Planned good units per working day at the hub's slowest stage (from engine_config means). */
  dailyCapacity: number;
  /** Working days the hub needs for qty at that capacity (rounded up). */
  daysNeeded: number;
  /** Working days from the order start to the deadline (same for every hub). */
  daysAvailable: number;
}
export const DecideAssignment = z.object({
  status: z.enum(["accepted", "declined"]),
  reason: z.string().trim().max(300).nullable().default(null),
  /** Ignored by the web route (always 'web'); the WhatsApp boundary sets 'whatsapp'. */
  source: Source.default("web"),
}).strict().refine((v) => v.status === "accepted" || (v.reason !== null && v.reason.length > 0), { message: "A decline needs a reason", path: ["reason"] });

export interface EventLogEntry {
  id: string; orderId: string | null; type: string; payload: Record<string, unknown>;
  actorLabel: string; source: Source | "system"; createdAt: string;
}

export const PutEngineConfig = z.object({
  input: z.record(z.string(), z.unknown()),   // EngineInput; checked with validateEngineInput
  meta: z.record(z.string(), z.object({
    cls: z.enum(["REPORTED", "PUBLIC_REFERENCE", "ASSUMED", "OBSERVED"]),
    source: z.string().max(300),
    confidence: z.enum(["High", "Medium", "Low"]),
  }).strict()).default({}),
}).strict();

export interface Coordinator { id: string; hubId: string; hubCode: HubCode; phoneMasked: string; label: string; active: boolean }
export const NewCoordinator = z.object({
  hubId: Uuid,
  phoneE164: z.string().regex(/^\+[1-9][0-9]{7,14}$/, "Use international format, e.g. +919876543210"),
  label: z.string().trim().min(1).max(60),
}).strict();

export interface StageLogRow {
  id: string; orderId: string; date: string; hubCode: HubCode; stageIndex: number;
  present: number; done: number; rejected: number; starved: boolean; materialUsable: number;
  source: Source; clientEventId: string;
}
export const NewStageLog = z.object({
  date: IsoDate, hubCode: HubCode, stageIndex: z.number().int().min(0).max(9),
  present: z.number().int().min(0), done: z.number().int().min(0), rejected: z.number().int().min(0),
  starved: z.boolean().default(false), materialUsable: z.number().int().min(0).default(0),
  source: Source, clientEventId: Uuid,
}).strict().refine((v) => v.rejected <= v.done, { message: "Rejected cannot exceed done", path: ["rejected"] });

export interface PackLogRow { id: string; orderId: string; date: string; packed: number; source: Source; clientEventId: string }
export const NewPackLog = z.object({ date: IsoDate, packed: z.number().int().min(0), source: Source, clientEventId: Uuid }).strict();

export const NewLogBatch = z.object({ stages: z.array(NewStageLog).max(60), pack: NewPackLog.nullable().default(null) }).strict()
  .refine((v) => v.stages.length > 0 || v.pack !== null, { message: "Enter at least one stage or the packed count", path: ["stages"] });
export type NewLogBatch = z.infer<typeof NewLogBatch>;
export interface LogBatchResult { stages: StageLogRow[]; pack: PackLogRow | null; replay: boolean; warnings: string[] }

/** Rebuilds the engine's DayLog[] from per-stage rows (A, pure). */
export type ToDayLogs = (input: EngineInput, stages: StageLogRow[], packs: PackLogRow[]) => DayLog[];

// ---------- auth + order detail (A) ----------
export const LoginBody = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
}).strict();
export interface Me { userId: string; email: string; enterpriseId: string; enterpriseName: string; synthetic: boolean; /** Public demo mode: no sign-in. */ demo: boolean }

/** Everything the order page needs in one read. */
export interface OrderDetail {
  order: Order;
  ref: string;
  hubs: Hub[];
  /** Newest first. Only the newest carries detail/state. */
  promises: PromiseWithDetail[];
  assignments: HubAssignment[];
  /** Latest decline per hub (kept after a hub is re-asked), for the order page. */
  declines: { hubId: string; hubCode: HubCode; reason: string; at: string }[];
  logs: { stages: StageLogRow[]; packs: PackLogRow[] };
  events: EventLogEntry[];
  configMeta: Record<string, Meta>;
  /** Base engine input for this order (enterprise setup + order fields). */
  baseInput: EngineInput;
}

// ---------- quality (B) ----------
export interface SpecItem { id: string; orderId: string; hubId: string; label: string; severity: Severity; description: string | null }
export const NewSpecItem = z.object({
  hubId: Uuid, label: z.string().trim().min(1).max(120), severity: Severity, description: z.string().trim().max(500).nullable().default(null),
}).strict();

export type AqlValue = 1.0 | 2.5 | 4.0;
export interface InspectionPlan {
  standard: "ISO 2859-1 single sampling, normal inspection";
  level: "II"; lotSize: number; codeLetter: string; sampleSize: number;   // sampleSize === lotSize means 100% inspection
  aql: { major: AqlValue; minor: AqlValue };
  accept: { critical: 0; major: number; minor: number };
  reject: { critical: 1; major: number; minor: number };
  criticalPolicy: "zero tolerance (enterprise policy, not from the ISO table)";
}
export interface InspectionLot {
  id: string; orderId: string; hubId: string; plan: InspectionPlan;
  result: LotResult; inspectedAt: string | null; inspectorLabel: string;
  dataOrigin: DataOrigin; clientEventId: string;
}
export const NewInspection = z.object({
  hubId: Uuid, lotSize: z.number().int().min(2).max(35000),
  aql: z.object({ major: z.union([z.literal(1), z.literal(2.5), z.literal(4)]), minor: z.union([z.literal(1), z.literal(2.5), z.literal(4)]) }).strict(),
  findings: z.array(z.object({ specItemId: Uuid, count: z.number().int().min(0).max(35000), note: z.string().trim().max(300).nullable().default(null) }).strict()).max(50),
  inspectorLabel: z.string().trim().min(1).max(60),
  clientEventId: Uuid,
}).strict();
export interface DefectFinding { id: string; lotId: string; specItemId: string; count: number; photoId: string | null; note: string | null }

export interface Delivery { orderId: string; deliveredOn: string; qtyDelivered: number; buyerRejects: number; dataOrigin: DataOrigin }
export const NewDelivery = z.object({ deliveredOn: IsoDate, qtyDelivered: z.number().int().min(0), buyerRejects: z.number().int().min(0) }).strict()
  .refine((v) => v.buyerRejects <= v.qtyDelivered, { message: "Rejects cannot exceed delivered quantity", path: ["buyerRejects"] });

// ---------- buyer + proof (B) ----------
export interface ShareLink { token: string; orderId: string; expiresAt: string; revokedAt: string | null }
export const NewShareLink = z.object({ days: z.number().int().min(1).max(60) }).strict();

/** The ONLY shape sent to a buyer. No costs, prices, wages, artisan names, phone numbers or other buyers. */
export interface BuyerOrderView {
  supplierName: string; product: string; qty: number; deadline: string;
  promise: { pOnTime: number; safeQty: number; p50: string | null; p80: string | null; updatedAt: string } | null;
  latestReason: string | null;
  progress: { packed: number; byHub: { name: string; component: string; madeGood: number }[]; asOf: string | null };
  inspections: { hubName: string; lotSize: number; sampleSize: number; result: LotResult; inspectedAt: string | null; photoUrls: string[] }[];
  dataOrigin: DataOrigin;
}

export interface ReliabilityRecord {
  orderId: string; promisedPOnTime: number; promisedQty: number; deadline: string;
  deliveredOn: string | null; qtyDelivered: number | null; onTime: boolean | null;
  unitsInspected: number; defectsFound: number; dataOrigin: DataOrigin;
}

export interface ReliabilitySummary {
  orders: number; closed: number;
  onTime: { rate: number | null; wilson95: [number, number] | null };
  defects: { rate: number | null; wilson95: [number, number] | null };
  calibration: { bin: [number, number]; n: number; meanPromised: number | null; observedOnTime: number | null }[];
  brier: number | null;
  synthetic: boolean;
}
