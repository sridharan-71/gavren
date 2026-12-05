// Local types for the quality / reliability / buyer stream. Shared shapes live in src/contracts.
import { z } from "zod";
import type { AqlValue, InspectionPlan, LotResult, DataOrigin, SpecItem, Delivery, ShareLink } from "@/contracts";

/** One class (major or minor) after following the ISO 2859-1 Table II-A arrows. */
export interface ClassPlan { aql: AqlValue; letter: string; sampleSize: number; accept: number; reject: number; viaArrow: boolean }

/** InspectionPlan plus how it was derived. Stored as the lot's plan (jsonb). */
export interface InspectionPlanDetail extends InspectionPlan {
  classPlans: { major: ClassPlan; minor: ClassPlan };
  notes: string[];
}

export interface DefectCounts { critical: number; major: number; minor: number }
export interface Judgement { result: Exclude<LotResult, "pending">; reasons: string[] }

export interface HubSummary { id: string; code: "A" | "B" | "C"; name: string; component: string }

export interface LotView {
  id: string; orderId: string; hubId: string; hubCode: string; hubName: string;
  plan: InspectionPlanDetail; result: LotResult; reasons: string[]; inspectedAt: string | null;
  inspectorLabel: string; dataOrigin: DataOrigin; clientEventId: string;
  counts: DefectCounts;
  findings: { id: string; specItemId: string; label: string; severity: "critical" | "major" | "minor"; count: number; note: string | null; photoId: string | null }[];
  photoIds: string[];
}

export interface SpecItemsResponse { items: SpecItem[]; hubs: HubSummary[] }
export type DeliveryResponse = Delivery | null;
export interface ShareLinkView extends ShareLink { createdAt: string; active: boolean; path: string }

/** Request bodies that carry the order id next to a contract body (contract schemas stay authoritative). */
export const OrderRef = z.object({ orderId: z.uuid() });

export interface PhotoUploadResult { id: string; lotId: string; mime: string; sizeBytes: number }

// Input types inferred from the contract schemas (the contract exports only the schemas for these).
import type { NewInspection as NewInspectionSchema, NewSpecItem as NewSpecItemSchema, NewDelivery as NewDeliverySchema } from "@/contracts";
export type NewInspectionInput = z.output<typeof NewInspectionSchema>;
export type NewSpecItemInput = z.output<typeof NewSpecItemSchema>;
export type NewDeliveryInput = z.output<typeof NewDeliverySchema>;
