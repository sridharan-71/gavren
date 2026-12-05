"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Factory, MessageCircle, UserPlus } from "lucide-react";
import type { Coordinator, Hub } from "@/contracts";
import { api, ApiCallError } from "@/lib/api";
import { Alert, Badge, Btn, Card, Field, PageHeader, SynthBanner, TextInput, useToast } from "@/components/ui";
import { HELP_LINES } from "./waHelp";

export function HubsAdmin({ hubs, coordinators, wa }: { hubs: Hub[]; coordinators: Coordinator[]; wa: { inbound: boolean; outbound: boolean } }) {
  const router = useRouter();
  const toast = useToast();
  const [f, setF] = useState({ hubId: hubs[0]?.id ?? "", phoneE164: "", label: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiCallError | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await api("/api/hubs/coordinators", { body: f }); toast("Coordinator added"); setF({ ...f, phoneE164: "", label: "" }); router.refresh(); }
    catch (x) { setErr(x instanceof ApiCallError ? x : null); } finally { setBusy(false); }
  }
  async function toggle(c: Coordinator) {
    try { await api(`/api/hubs/coordinators/${c.id}`, { method: "PATCH", body: { active: !c.active } }); router.refresh(); }
    catch (x) { setErr(x instanceof ApiCallError ? x : null); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Hubs & WhatsApp" subtitle="Village hubs, and the coordinators allowed to send updates by WhatsApp." />
      {hubs.some((h) => h.dataOrigin === "synthetic") && <SynthBanner />}
      <div className="grid gap-4 md:grid-cols-3">
        {hubs.map((h) => (
          <Card key={h.id}>
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent-50 text-accent"><Factory className="h-5 w-5" aria-hidden /></div>
              <div className="min-w-0"><div className="font-semibold text-ink">{h.name}</div><div className="text-sm text-muted">{h.component}</div>
                <div className="mt-2 text-xs text-muted">{coordinators.filter((c) => c.hubId === h.id && c.active).length} active coordinator(s)</div></div>
            </div>
          </Card>
        ))}
      </div>

      <Card title="Coordinators (WhatsApp allowlist)" subtitle="Only these numbers can log production or answer hub requests by WhatsApp. Numbers are shown masked." pad={false}>
        {coordinators.length === 0 ? <p className="px-5 py-6 text-sm text-muted">No coordinators yet.</p> : (
          <ul className="divide-y divide-line-soft">
            {coordinators.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0 text-sm"><span className="font-medium text-ink">{c.label}</span> <span className="text-muted">· Hub {c.hubCode} · <span className="num">{c.phoneMasked}</span></span></div>
                <div className="flex items-center gap-2"><Badge tone={c.active ? "ok" : "neutral"}>{c.active ? "Active" : "Paused"}</Badge><Btn size="sm" kind="secondary" onClick={() => toggle(c)}>{c.active ? "Pause" : "Activate"}</Btn></div>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={add} className="grid gap-3 border-t border-line-soft px-5 py-4 sm:grid-cols-[auto_1fr_1fr_auto] sm:items-end">
          <Field label="Hub">
            <select value={f.hubId} onChange={(e) => setF({ ...f, hubId: e.target.value })} className="h-10 w-full rounded-lg border border-line bg-white px-2 text-sm">
              {hubs.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
          </Field>
          <Field label="Phone (international)"><TextInput required placeholder="+919876543210" value={f.phoneE164} onChange={(e) => setF({ ...f, phoneE164: e.target.value.replace(/\s/g, "") })} className="h-10" /></Field>
          <Field label="Label"><TextInput required maxLength={60} placeholder="e.g. Hub A coordinator" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} className="h-10" /></Field>
          <Btn type="submit" disabled={busy}><UserPlus className="h-4 w-4" aria-hidden />Add</Btn>
        </form>
        {err && <div className="px-5 pb-4"><Alert title={err.message} items={err.details.map((d) => d.message)} /></div>}
      </Card>

      <Card title={<span className="flex items-center gap-2"><MessageCircle className="h-4 w-4 text-ok" aria-hidden />WhatsApp connection</span>}>
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap gap-2">
            <Badge tone={wa.inbound ? "ok" : "neutral"}>Incoming messages: {wa.inbound ? "configured" : "not configured"}</Badge>
            <Badge tone={wa.outbound ? "ok" : "neutral"}>Replies: {wa.outbound ? "configured" : "not configured (recorded, not sent)"}</Badge>
          </div>
          <p className="text-muted">The webhook is <code className="rounded bg-line-soft px-1">/api/whatsapp/webhook</code>. Every message must carry a valid Meta signature. Nothing changes until the coordinator replies YES, and then it goes through the same checks as the web app.</p>
          <pre className="whitespace-pre-wrap rounded-lg bg-bg px-3 py-2 font-mono text-xs text-ink">{HELP_LINES}</pre>
        </div>
      </Card>
    </div>
  );
}
