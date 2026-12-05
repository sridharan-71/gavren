// Small shared pieces for the operations pages (server- and client-safe: no hooks).
import Link from "next/link";
import type { ReactNode } from "react";
import type { AssignmentStatus, OrderStatus } from "@/contracts";
import { pctShort } from "@/lib/display";
import { Badge } from "@/components/ui";

const STATUS: Record<OrderStatus, { label: string; tone: "neutral" | "accent" | "info" | "ok" | "bad" }> = {
  draft: { label: "Draft", tone: "neutral" },
  promised: { label: "Promised", tone: "accent" },
  in_production: { label: "In production", tone: "info" },
  delivered: { label: "Delivered", tone: "ok" },
  cancelled: { label: "Cancelled", tone: "bad" },
};
export function StatusBadge({ status }: { status: OrderStatus }) {
  const s = STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

const A_TONE: Record<AssignmentStatus, "neutral" | "ok" | "bad"> = { proposed: "neutral", accepted: "ok", declined: "bad" };
const A_LABEL: Record<AssignmentStatus, string> = { proposed: "Waiting for hub", accepted: "Accepted", declined: "Declined" };
export function AssignmentBadge({ status }: { status: AssignmentStatus }) {
  return <Badge tone={A_TONE[status]}>{A_LABEL[status]}</Badge>;
}

/** On-time chance, coloured against the order's promise bar. */
export function ChanceBadge({ p, threshold }: { p: number; threshold: number }) {
  return <Badge tone={p >= threshold ? "ok" : p >= threshold - 0.15 ? "warn" : "bad"}>{pctShort(p)} on time</Badge>;
}

export function RefTag({ refText }: { refText: string }) {
  return <span className="num rounded bg-line-soft px-1.5 py-0.5 font-mono text-[11px] text-muted">#{refText}</span>;
}

export const fmtWhen = (isoTs: string) => new Date(isoTs).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function LinkBtn({ href, children, kind = "primary", size = "md" }: { href: string; children: ReactNode; kind?: "primary" | "secondary"; size?: "sm" | "md" }) {
  const k = kind === "primary" ? "bg-accent text-white hover:bg-accent-600 shadow-sm" : "border border-line bg-white text-ink hover:bg-bg";
  const s = size === "sm" ? "h-8 px-2.5 text-[13px] gap-1.5" : "h-10 px-3.5 text-sm gap-2";
  return <Link href={href} className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors ${k} ${s}`}>{children}</Link>;
}

/** Plain-English labels for activity entries. */
export function eventText(type: string, p: Record<string, unknown>): string {
  const s = (k: string) => (p[k] === undefined || p[k] === null ? "" : String(p[k]));
  switch (type) {
    case "order.created": return `Order created: ${s("qty")} kits due ${s("deadline")}.`;
    case "order.status_changed": return `Status changed from ${s("from").replace("_", " ")} to ${s("to").replace("_", " ")}${p.why ? ` (${s("why")})` : ""}.`;
    case "promise.computed": return `${p.kind === "repromise" ? "Re-promise" : "Promise"} calculated: ${s("offer")} (${pctShort(Number(p.pOnTime))} on time${Array.isArray(p.levers) && p.levers.length ? `, ${p.levers.length} fix${p.levers.length > 1 ? "es" : ""}` : ""}).`;
    case "assignment.proposed": return `Hub ${s("hub")} asked to make ${s("qty")}.`;
    case "assignment.reproposed": return `Hub ${s("hub")} asked again for ${s("qty")} after declining.`;
    case "assignment.accepted": return `Hub ${s("hub")} accepted ${s("qty")}.`;
    case "assignment.declined": return `Hub ${s("hub")} declined: “${s("reason")}”.`;
    case "log.recorded": return `Daily log saved for ${Array.isArray(p.dates) ? p.dates.join(", ") : ""}${p.packed !== null && p.packed !== undefined ? ` (${s("packed")} kits packed)` : ""}.`;
    case "log.corrected": return `Daily log corrected for ${Array.isArray(p.dates) ? p.dates.join(", ") : ""}.`;
    case "whatsapp.pending": return `WhatsApp update from Hub ${s("hub")} waiting for YES.`;
    case "config.updated": return "Production setup saved.";
    default: return type.replace(/[._]/g, " ");
  }
}
