"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PackagePlus, ScanText, Wand2 } from "lucide-react";
import { parseRules } from "@/lib/parse";
import { api, ApiCallError, newId } from "@/lib/api";
import type { Order } from "@/contracts";
import { Alert, Btn, Card, Field, InfoTip, Segmented, TextInput } from "@/components/ui";

const SAMPLE = "Hi, we'd like 1,500 gift sets, same as the sample you sent (bowl + coaster set + diya pair), delivered by 20 Jan 2027 for our Pongal employee gifting. Can you confirm? - Priya, Northwind Corporate Gifts";

export function NewOrderForm({ defaults }: { defaults: { start: string; horizonDays: number; product: string } }) {
  const router = useRouter();
  const [f, setF] = useState({ buyerName: "", product: defaults.product, qty: "1500", start: defaults.start, deadline: "", threshold: 0.8 });
  const [paste, setPaste] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiCallError | null>(null);
  const [eventId] = useState(newId); // same id on retry → the server never creates the order twice
  const set = (k: keyof typeof f, v: string | number) => setF((x) => ({ ...x, [k]: v }));

  async function read() {
    const text = paste.trim();
    if (!text) return;
    const today = new Date().toISOString().slice(0, 10);
    let res: { qty?: number | null; deadline?: string | null; customer?: string | null } | null = null;
    try {
      const r = await fetch("/api/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, today }) });
      if (r.ok) { const j = await r.json(); if (!j.disabled && !j.error) res = j; }
    } catch { /* rules below */ }
    const rules = parseRules(text, today);
    const qty = res?.qty ?? rules.qty, deadline = res?.deadline ?? rules.deadline, customer = res?.customer ?? rules.customer;
    setF((x) => ({ ...x, qty: qty ? String(qty) : x.qty, deadline: deadline ?? x.deadline, buyerName: customer ?? x.buyerName }));
    setNotes(["Read automatically. Check every field below before saving.", ...rules.notes]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const { data } = await api<Order>("/api/orders", { body: { buyerName: f.buyerName, product: f.product, qty: Number(f.qty), start: f.start, deadline: f.deadline, threshold: f.threshold, clientEventId: eventId } });
      router.push(`/orders/${data.id}`);
    } catch (x) {
      setErr(x instanceof ApiCallError ? x : new ApiCallError("INTERNAL", "Could not save the order."));
      setBusy(false);
    }
  }
  const fe = (path: string) => err?.for(path) ?? [];
  const errText = (path: string) => fe(path).length ? <span className="mt-1 block text-xs text-bad">{fe(path).join(" ")}</span> : null;

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card title="Buyer message" subtitle="Optional: paste the message and the fields are filled in for you to check.">
        <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={3} placeholder="e.g. We need 1,500 gift sets by 20 January…"
          className="w-full resize-y rounded-lg border border-line bg-white p-2.5 text-sm placeholder:text-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15" />
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn size="sm" onClick={read} disabled={!paste.trim()}><ScanText className="h-4 w-4" aria-hidden />Read message</Btn>
          <Btn size="sm" kind="secondary" onClick={() => setPaste(SAMPLE)}><Wand2 className="h-4 w-4" aria-hidden />Use sample</Btn>
        </div>
        {notes.length > 0 && <div className="mt-3"><Alert tone="info" title={notes[0]} items={notes.slice(1)} /></div>}
      </Card>

      <Card title="Order details">
        <div className="space-y-4">
          <Field label="Buyer"><TextInput required maxLength={120} value={f.buyerName} onChange={(e) => set("buyerName", e.target.value)} className="h-11" placeholder="Company or person" />{errText("buyerName")}</Field>
          <Field label="Product"><TextInput required maxLength={160} value={f.product} onChange={(e) => set("product", e.target.value)} className="h-11" />{errText("product")}</Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Quantity (kits)"><TextInput required type="number" inputMode="numeric" min={1} step={1} value={f.qty} onChange={(e) => set("qty", e.target.value)} className="num h-11" />{errText("qty")}</Field>
            <Field label="Production starts"><TextInput required type="date" value={f.start} onChange={(e) => set("start", e.target.value)} className="h-11" />{errText("start")}</Field>
            <Field label="Deadline"><TextInput required type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} className="h-11" />{errText("deadline")}</Field>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-ink">Required confidence<InfoTip text="How sure GAVREN must be before it calls a promise safe. 80% means at least 80% of simulated futures deliver on time." /></div>
            <Segmented ariaLabel="Required confidence" value={f.threshold} onChange={(t) => set("threshold", t)} options={[0.7, 0.8, 0.9].map((t) => ({ value: t, label: `${Math.round(t * 100)}%` }))} />
          </div>
          <p className="text-xs text-muted">The forecast covers {defaults.horizonDays} working days from the start date. Orders are saved as synthetic in this demo enterprise.</p>
        </div>
      </Card>
      {err && <Alert title={err.message} items={err.details.length ? err.details.map((d) => d.message) : undefined} />}
      <Btn type="submit" disabled={busy} className="h-11 w-full sm:w-auto"><PackagePlus className="h-4 w-4" aria-hidden />{busy ? "Saving…" : "Save order and continue"}</Btn>
    </form>
  );
}
