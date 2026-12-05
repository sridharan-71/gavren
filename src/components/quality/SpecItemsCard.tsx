"use client";
import { useState } from "react";
import { Alert, Badge, Btn, Card, Field, Segmented, TextInput, useToast } from "@/components/ui";
import type { Severity, SpecItem } from "@/contracts";
import type { HubSummary } from "@/server/quality/types";
import { api, errText } from "./api";

export const SEV_TONE = { critical: "bad", major: "warn", minor: "neutral" } as const;
export const SEV_HELP: Record<Severity, string> = {
  critical: "Unsafe or unusable. One piece rejects the lot.",
  major: "Likely to fail the buyer's use.",
  minor: "Cosmetic. Does not affect use.",
};

export function HubSelect({ hubs, value, onChange }: { hubs: HubSummary[]; value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Hub"
      className="h-11 w-full rounded-lg border border-line bg-white px-2.5 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/15">
      {hubs.map((h) => <option key={h.id} value={h.id}>{h.name} — {h.component}</option>)}
    </select>
  );
}

export function SpecItemsCard({ orderId, hubs, items, onSaved }: { orderId: string; hubs: HubSummary[]; items: SpecItem[]; onSaved: () => void }) {
  const toast = useToast();
  const [hubId, setHubId] = useState(hubs[0]?.id ?? "");
  const [label, setLabel] = useState("");
  const [severity, setSeverity] = useState<Severity>("major");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const add = async () => {
    setBusy(true); setErr(null);
    try {
      await api("/api/spec-items", { method: "POST", body: JSON.stringify({ orderId, hubId, label: label.trim(), severity, description: description.trim() || null }) });
      setLabel(""); setDescription(""); toast("Spec item added"); onSaved();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };

  return (
    <Card title="What to check (spec items)" subtitle="Defects the inspector looks for, per hub. Agree these with the buyer.">
      <div className="space-y-4">
        {hubs.map((h) => {
          const mine = items.filter((i) => i.hubId === h.id);
          return (
            <div key={h.id}>
              <div className="mb-1.5 text-[13px] font-semibold text-ink">{h.name} <span className="font-normal text-muted">· {h.component}</span></div>
              {mine.length === 0 ? <p className="text-[13px] text-subtle">No spec items yet.</p> : (
                <ul className="divide-y divide-line-soft rounded-lg border border-line">
                  {mine.map((i) => (
                    <li key={i.id} className="flex items-start gap-2 px-3 py-2 text-sm">
                      <Badge tone={SEV_TONE[i.severity]}>{i.severity}</Badge>
                      <div className="min-w-0"><div className="text-ink">{i.label}</div>{i.description && <div className="text-[12px] text-muted">{i.description}</div>}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        <div className="rounded-lg border border-dashed border-line p-3">
          <div className="mb-2 text-[13px] font-semibold text-ink">Add a spec item</div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Hub"><HubSelect hubs={hubs} value={hubId} onChange={setHubId} /></Field>
            <Field label="Defect to check"><TextInput value={label} maxLength={120} placeholder="e.g. Crack in rim" onChange={(e) => setLabel(e.target.value)} className="h-11" /></Field>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-ink">Severity</span>
              <Segmented ariaLabel="Severity" value={severity} onChange={setSeverity} options={[{ value: "critical", label: "Critical" }, { value: "major", label: "Major" }, { value: "minor", label: "Minor" }]} />
              <p className="mt-1 text-[12px] text-muted">{SEV_HELP[severity]}</p>
            </div>
            <Field label="Description (optional)"><TextInput value={description} maxLength={500} onChange={(e) => setDescription(e.target.value)} className="h-11" /></Field>
          </div>
          {err && <div className="mt-3"><Alert title="Not saved">{err}</Alert></div>}
          <div className="mt-3"><Btn onClick={add} disabled={busy || !label.trim() || !hubId}>Add spec item</Btn></div>
        </div>
      </div>
    </Card>
  );
}
