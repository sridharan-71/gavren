"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, MessageCircle, Send, TriangleAlert, XCircle } from "lucide-react";
import { orderRef, type AllocationSuggestion, type HubAssignment, type OrderDetail } from "@/contracts";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { api, ApiCallError, newId } from "@/lib/api";
import { Alert, Btn, Card, Skeleton, useToast } from "@/components/ui";
import { AssignmentBadge, fmtWhen } from "./bits";

/** wa.me link with a ready message. No phone number is filled in: the operator picks the contact and sends it. */
function waLink(text: string) { return `https://wa.me/?text=${encodeURIComponent(text)}`; }

export function HubsSection({ detail }: { detail: OrderDetail }) {
  const router = useRouter();
  const toast = useToast();
  const { order, hubs, assignments, declines } = detail;
  const ref = orderRef(order.id);
  const editable = order.status !== "delivered" && order.status !== "cancelled";
  const [sug, setSug] = useState<AllocationSuggestion[] | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const [declining, setDeclining] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiCallError | null>(null);

  useEffect(() => {
    api<{ suggestion: AllocationSuggestion[] }>(`/api/orders/${order.id}/assignments`).then(({ data }) => {
      setSug(data.suggestion);
      setQty((q) => ({ ...Object.fromEntries(data.suggestion.map((s) => [s.hubId, s.qty])), ...q }));
    }).catch(() => setSug([]));
  }, [order.id]);

  async function run(fn: () => Promise<unknown>, okText: string) {
    setBusy(true); setErr(null);
    try { await fn(); toast(okText); router.refresh(); } catch (e) { setErr(e instanceof ApiCallError ? e : new ApiCallError("INTERNAL", "Something went wrong.")); } finally { setBusy(false); }
  }
  const propose = (hubIds: string[]) => run(() => api(`/api/orders/${order.id}/assignments`, { body: { items: hubIds.map((hubId) => ({ hubId, qty: Math.round(qty[hubId] ?? order.qty) })), clientEventId: newId() } }), hubIds.length > 1 ? "Hubs asked" : "Hub asked");
  const decide = (a: HubAssignment, status: "accepted" | "declined") => run(async () => {
    await api(`/api/assignments/${a.id}/decision`, { body: { status, reason: status === "declined" ? (reason[a.id] ?? "").trim() : null } });
    setDeclining(null);
  }, status === "accepted" ? `Hub ${a.hubCode} accepted` : `Hub ${a.hubCode} declined`);

  const unasked = hubs.filter((h) => !assignments.some((a) => a.hubId === h.id));
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted">Every kit needs one part from every hub, so each hub is asked to make its part. Record each hub&apos;s answer here, or the hub coordinator answers by WhatsApp (ACCEPT {ref} / DECLINE {ref} reason).</p>
      {err && <Alert title={err.message} items={err.details.map((d) => d.message)} />}

      {unasked.length > 0 && editable && (
        <Card title={assignments.length ? "Hubs not asked yet" : "Suggested allocation"} subtitle="Planned capacity comes from the production setup (mean values): people × usual rate × attendance × good share, at the hub's slowest stage." pad={false}>
          {!sug ? <div className="space-y-2 p-5"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : (
            <>
              <ul className="divide-y divide-line-soft">
                {unasked.map((h) => {
                  const s = sug.find((x) => x.hubId === h.id);
                  const tight = s && s.daysNeeded > s.daysAvailable;
                  return (
                    <li key={h.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-ink">{h.name} <span className="font-normal text-muted">— {h.component}</span></div>
                        {s && <div className={`num mt-0.5 text-xs ${tight ? "text-bad" : "text-muted"}`}>About {n(s.dailyCapacity)} good per working day · needs {s.daysNeeded} of {s.daysAvailable} working days{tight && " (more than available)"}</div>}
                      </div>
                      <label className="flex items-center gap-2 text-xs text-muted">Qty
                        <input type="number" min={1} inputMode="numeric" value={qty[h.id] ?? order.qty} onChange={(e) => setQty({ ...qty, [h.id]: Number(e.target.value) })}
                          className="num h-10 w-24 rounded-lg border border-line px-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
                      </label>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t border-line-soft px-5 py-3"><Btn disabled={busy} onClick={() => propose(unasked.map((h) => h.id))}><Send className="h-4 w-4" aria-hidden />Ask {unasked.length > 1 ? `these ${unasked.length} hubs` : "this hub"}</Btn></div>
            </>
          )}
        </Card>
      )}

      {assignments.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          {assignments.map((a) => {
            const hub = hubs.find((h) => h.id === a.hubId);
            const earlier = declines.find((d) => d.hubId === a.hubId);
            const msg = `GAVREN order #${ref}: please make ${a.qty} × ${hub?.component ?? "parts"} for delivery by ${fmt(order.deadline)}. Reply ACCEPT ${ref} or DECLINE ${ref} <reason>.`;
            return (
              <Card key={a.id} title={<span className="flex items-center gap-2">{hub?.name ?? `Hub ${a.hubCode}`}<AssignmentBadge status={a.status} /></span>} subtitle={`${hub?.component ?? ""} · ${n(a.qty)}`}>
                <div className="space-y-3 text-sm">
                  {a.decidedAt && <div className="text-xs text-muted">{a.status === "accepted" ? "Accepted" : "Declined"} {fmtWhen(a.decidedAt)}{a.source === "whatsapp" ? " · by WhatsApp" : ""}</div>}
                  {a.status === "declined" && (
                    <>
                      <Alert title="Declined" >“{a.reason}”. Plan a new allocation for this part: ask again with a different quantity or after agreeing new terms.</Alert>
                      {editable && <div className="flex flex-wrap items-center gap-2">
                        <input type="number" min={1} aria-label="New quantity" value={qty[a.hubId] ?? a.qty} onChange={(e) => setQty({ ...qty, [a.hubId]: Number(e.target.value) })}
                          className="num h-10 w-24 rounded-lg border border-line px-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
                        <Btn size="sm" disabled={busy} onClick={() => propose([a.hubId])}><Send className="h-3.5 w-3.5" aria-hidden />Ask again</Btn>
                      </div>}
                    </>
                  )}
                  {a.status !== "declined" && earlier && <p className="flex items-start gap-1.5 text-xs text-warn"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />Declined earlier ({fmtWhen(earlier.at)}): “{earlier.reason}”</p>}
                  {a.status === "proposed" && editable && (
                    declining === a.id ? (
                      <div className="space-y-2">
                        <label className="block text-xs font-medium text-ink">Reason the hub gave (required)
                          <textarea rows={2} maxLength={300} value={reason[a.id] ?? ""} onChange={(e) => setReason({ ...reason, [a.id]: e.target.value })}
                            className="mt-1 w-full rounded-lg border border-line p-2 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
                        </label>
                        <div className="flex gap-2">
                          <Btn size="sm" kind="danger" disabled={busy || !(reason[a.id] ?? "").trim()} onClick={() => decide(a, "declined")}>Record decline</Btn>
                          <Btn size="sm" kind="secondary" onClick={() => setDeclining(null)}>Back</Btn>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <Btn size="sm" disabled={busy} onClick={() => decide(a, "accepted")}><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Record accept</Btn>
                        <Btn size="sm" kind="secondary" disabled={busy} onClick={() => setDeclining(a.id)}><XCircle className="h-3.5 w-3.5" aria-hidden />Record decline</Btn>
                      </div>
                    )
                  )}
                  {a.status === "proposed" && editable && (
                    <a href={waLink(msg)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline">
                      <MessageCircle className="h-3.5 w-3.5" aria-hidden />Share request on WhatsApp
                    </a>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {assignments.some((a) => a.status === "proposed") && <p className="text-xs text-muted">The WhatsApp link only opens WhatsApp with the message filled in. You choose the contact and send it yourself; GAVREN does not send it. The reply comes back here only if the WhatsApp webhook is set up (see Hubs &amp; WhatsApp).</p>}
    </div>
  );
}
