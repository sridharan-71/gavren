"use client";
import { useState } from "react";
import { Alert, Badge, Btn, Card, Field, TextInput, useToast } from "@/components/ui";
import type { Delivery } from "@/contracts";
import { api, errText, fmtDay } from "./api";

export function DeliveryCard({ orderId, delivery, onSaved }: { orderId: string; delivery: Delivery | null; onSaved: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState(!delivery);
  const [deliveredOn, setDeliveredOn] = useState(delivery?.deliveredOn ?? new Date().toISOString().slice(0, 10));
  const [qty, setQty] = useState(String(delivery?.qtyDelivered ?? ""));
  const [rejects, setRejects] = useState(String(delivery?.buyerRejects ?? "0"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await api("/api/delivery", { method: "PUT", body: JSON.stringify({ orderId, deliveredOn, qtyDelivered: Number(qty), buyerRejects: Number(rejects) }) });
      toast("Delivery saved. Order marked delivered."); setEditing(false); onSaved();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };

  return (
    <Card title="Delivery" subtitle="Closes the order. Used for the reliability record.">
      {delivery && !editing ? (
        <div className="space-y-2 text-sm">
          <div>Delivered on <b>{fmtDay(delivery.deliveredOn)}</b></div>
          <div className="num">Quantity delivered <b>{delivery.qtyDelivered}</b> · buyer rejects <b>{delivery.buyerRejects}</b></div>
          {delivery.dataOrigin === "synthetic" && <Badge tone="info">Synthetic demo data</Badge>}
          <div><Btn kind="secondary" size="sm" onClick={() => setEditing(true)}>Correct delivery</Btn></div>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Delivered on"><TextInput type="date" value={deliveredOn} onChange={(e) => setDeliveredOn(e.target.value)} className="h-11" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity delivered"><TextInput type="number" inputMode="numeric" min={0} value={qty} onChange={(e) => setQty(e.target.value)} className="h-11" /></Field>
            <Field label="Rejected by buyer"><TextInput type="number" inputMode="numeric" min={0} value={rejects} onChange={(e) => setRejects(e.target.value)} className="h-11" /></Field>
          </div>
          {err && <Alert title="Not saved">{err}</Alert>}
          <div className="flex gap-2">
            <Btn onClick={save} disabled={busy || qty === "" || !deliveredOn}>{busy ? "Saving…" : "Save delivery"}</Btn>
            {delivery && <Btn kind="ghost" onClick={() => setEditing(false)}>Cancel</Btn>}
          </div>
        </div>
      )}
    </Card>
  );
}
