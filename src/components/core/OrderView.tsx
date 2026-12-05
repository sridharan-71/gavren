"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Ban, CheckCircle2, ClipboardList, Factory, PackageCheck, Truck } from "lucide-react";
import type { OrderDetail, OrderStatus } from "@/contracts";
import { fmt } from "@/engine/calendar";
import { n } from "@/lib/display";
import { api, ApiCallError } from "@/lib/api";
import { OrderQualityPanel } from "@/components/quality/OrderQualityPanel";
import { Alert, Btn, Card, PageHeader, SynthBanner, useToast } from "@/components/ui";
import { eventText, fmtWhen, LinkBtn, RefTag, StatusBadge } from "./bits";
import { PromiseSection } from "./PromiseSection";
import { HubsSection } from "./HubsSection";

const SECTIONS = [["promise", "Promise"], ["hubs", "Hubs"], ["log", "Daily log"], ["quality", "Quality"], ["activity", "Activity"]] as const;

export function OrderView({ detail, today }: { detail: OrderDetail; today: string }) {
  const { order, ref, assignments, logs, events } = detail;
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const accepted = assignments.filter((a) => a.status === "accepted").length;
  const latest = detail.promises[0] ?? null;
  const packed = logs.packs.reduce((a, p) => a + p.packed, 0);
  const logDates = [...new Set([...logs.stages.map((s) => s.date), ...logs.packs.map((p) => p.date)])].sort();

  async function move(status: OrderStatus, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true); setErr(null);
    try {
      await api(`/api/orders/${order.id}`, { method: "PATCH", body: { status } });
      toast(`Order is now ${status.replace("_", " ")}`);
      router.refresh();
    } catch (e) { setErr(e instanceof ApiCallError ? e : null); } finally { setBusy(false); }
  }

  const open = order.status === "draft" || order.status === "promised" || order.status === "in_production";
  return (
    <div className="space-y-6">
      <PageHeader title={order.buyerName} subtitle={`${order.product} · ${n(order.qty)} kits · starts ${fmt(order.start)} · due ${fmt(order.deadline)} · promise bar ${Math.round(order.threshold * 100)}%`}
        actions={<div className="flex flex-wrap items-center gap-2"><RefTag refText={ref} /><StatusBadge status={order.status} /></div>} />
      {order.dataOrigin === "synthetic" && <SynthBanner />}

      <nav aria-label="Order sections" className="sticky top-14 z-20 -mx-4 flex gap-1 overflow-x-auto border-b border-line bg-bg/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:top-0 lg:mx-0 lg:rounded-xl lg:border lg:px-2">
        {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex h-9 shrink-0 items-center rounded-lg px-3 text-[13px] font-medium text-muted hover:bg-white hover:text-ink">{label}</a>)}
      </nav>

      {open && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-4 py-3 shadow-[var(--shadow-card)]">
          <span className="mr-auto text-[13px] text-muted">
            {order.status === "draft" && (latest ? "Promise checked. Confirm it once the buyer agrees." : "Next: check feasibility.")}
            {order.status === "promised" && `Waiting for hubs: ${accepted} of ${detail.hubs.length} accepted. Production starts when all accept.`}
            {order.status === "in_production" && `In production · ${n(packed)} of ${n(order.qty)} kits packed.`}
          </span>
          {order.status === "draft" && <Btn size="sm" disabled={busy || !latest} onClick={() => move("promised")}><CheckCircle2 className="h-4 w-4" aria-hidden />Confirm promise to buyer</Btn>}
          {order.status === "promised" && accepted >= detail.hubs.length && <Btn size="sm" disabled={busy} onClick={() => move("in_production")}><Factory className="h-4 w-4" aria-hidden />Start production</Btn>}
          {order.status === "in_production" && <Btn size="sm" disabled={busy} onClick={() => move("delivered", "Mark this order as delivered? Logs and promises will be closed.")}><Truck className="h-4 w-4" aria-hidden />Mark delivered</Btn>}
          <Btn size="sm" kind="danger" disabled={busy} onClick={() => move("cancelled", "Cancel this order? This cannot be undone.")}><Ban className="h-4 w-4" aria-hidden />Cancel order</Btn>
        </div>
      )}
      {err && <Alert title={err.message} items={err.details.map((d) => d.message)} />}

      <section id="promise" className="scroll-mt-28 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Promise</h2>
        <PromiseSection detail={detail} />
      </section>

      <section id="hubs" className="scroll-mt-28 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Hubs</h2>
        <HubsSection detail={detail} />
      </section>

      <section id="log" className="scroll-mt-28 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Daily log</h2>
        <Card title={logDates.length ? `${logDates.length} working day${logDates.length > 1 ? "s" : ""} logged` : "No days logged yet"}
          subtitle={logDates.length ? `Last log ${fmt(logDates[logDates.length - 1])} · ${n(packed)} of ${n(order.qty)} kits packed` : "Hub coordinators log each stage once a day, on the web or by WhatsApp."}
          actions={order.status === "promised" || order.status === "in_production" ? <LinkBtn href={`/log/${order.id}`} size="sm"><ClipboardList className="h-4 w-4" aria-hidden />Open daily log</LinkBtn> : undefined} pad={false}>
          {logDates.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-[13px]">
                <thead><tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-subtle"><th className="py-2 pl-5">Day</th>{detail.baseInput.hubs.map((h) => <th key={h.name} className="px-2 text-right">{h.name} done (rej)</th>)}<th className="pr-5 text-right">Packed</th></tr></thead>
                <tbody>{[...logDates].reverse().slice(0, 10).map((d) => (
                  <tr key={d} className="border-b border-line-soft last:border-0">
                    <td className="py-2 pl-5 text-ink">{fmt(d)}</td>
                    {(["A", "B", "C"] as const).slice(0, detail.baseInput.hubs.length).map((c) => {
                      const r = logs.stages.find((s) => s.date === d && s.hubCode === c && s.stageIndex === 0);
                      return <td key={c} className="num px-2 text-right text-ink">{r ? <>{r.done} <span className="text-subtle">({r.rejected})</span>{r.source === "whatsapp" && <span className="ml-1 text-[10px] text-info">WA</span>}</> : <span className="text-subtle">—</span>}</td>;
                    })}
                    <td className="num pr-5 text-right font-medium text-ink">{logs.packs.find((p) => p.date === d)?.packed ?? "—"}</td>
                  </tr>))}
                </tbody>
              </table>
              <p className="border-t border-line-soft px-5 py-2.5 text-xs text-muted">First stage per hub. Logs are per stage and group; no individual tracking. Today is {fmt(today)}.</p>
            </div>
          )}
        </Card>
      </section>

      <section id="quality" className="scroll-mt-28 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Quality</h2>
        <OrderQualityPanel orderId={order.id} />
      </section>

      <section id="activity" className="scroll-mt-28 space-y-4">
        <h2 className="text-lg font-semibold text-ink">Activity</h2>
        <Card pad={false}>
          {events.length === 0 ? <p className="px-5 py-6 text-sm text-muted">No activity yet.</p> : (
            <ol className="divide-y divide-line-soft">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3">
                  <span className="min-w-0 text-sm text-ink">{eventText(e.type, e.payload)}</span>
                  <span className="text-xs text-muted">{e.actorLabel} · {e.source === "whatsapp" ? "WhatsApp" : e.source} · {fmtWhen(e.createdAt)}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <p className="flex items-center gap-1.5 text-xs text-subtle"><PackageCheck className="h-3.5 w-3.5" aria-hidden />Every change to this order is recorded here. <Link href="/promises" className="underline">All promises</Link></p>
      </section>
    </div>
  );
}
