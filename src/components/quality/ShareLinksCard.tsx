"use client";
import { useState } from "react";
import { Copy, Link2 } from "lucide-react";
import { Alert, Badge, Btn, Card, Segmented, useToast } from "@/components/ui";
import type { ShareLinkView } from "@/server/quality/types";
import { api, errText, fmtDateTime } from "./api";

export function ShareLinksCard({ orderId, links, onChanged }: { orderId: string; links: ShareLinkView[]; onChanged: () => void }) {
  const toast = useToast();
  const [days, setDays] = useState(14);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const url = (l: ShareLinkView) => (typeof window === "undefined" ? l.path : `${window.location.origin}${l.path}`);

  const create = async () => {
    setBusy(true); setErr(null);
    try { await api("/api/share-links", { method: "POST", body: JSON.stringify({ orderId, days }) }); toast("Buyer link created"); onChanged(); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const revoke = async (l: ShareLinkView) => {
    if (!confirm("Stop this link? The buyer will no longer be able to open it.")) return;
    try { await api(`/api/share-links/${encodeURIComponent(l.token)}`, { method: "DELETE" }); toast("Link stopped", "info"); onChanged(); }
    catch (e) { setErr(errText(e)); }
  };
  const copy = async (l: ShareLinkView) => {
    try { await navigator.clipboard.writeText(url(l)); toast("Link copied"); } catch { prompt("Copy this link:", url(l)); }
  };

  return (
    <Card title="Buyer link" subtitle="Read-only page: promise, progress by hub, inspection results and photos. No prices, wages or names.">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented ariaLabel="Link valid for" value={days} onChange={setDays} options={[{ value: 7, label: "7 days" }, { value: 14, label: "14 days" }, { value: 30, label: "30 days" }]} />
        <Btn onClick={create} disabled={busy}><Link2 className="h-4 w-4" aria-hidden />Create link</Btn>
      </div>
      {err && <div className="mt-3"><Alert title="Something went wrong">{err}</Alert></div>}
      {links.length > 0 && (
        <ul className="mt-4 divide-y divide-line-soft rounded-lg border border-line">
          {links.map((l) => (
            <li key={l.token} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[13px]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={l.active ? "ok" : "neutral"}>{l.active ? "Active" : l.revokedAt ? "Stopped" : "Expired"}</Badge>
                  <span className="truncate font-mono text-[12px] text-muted">/b/{l.token.slice(0, 10)}…</span>
                </div>
                <div className="text-[12px] text-subtle">{l.revokedAt ? `Stopped ${fmtDateTime(l.revokedAt)}` : `Valid until ${fmtDateTime(l.expiresAt)}`}</div>
              </div>
              {l.active && (
                <div className="flex gap-1.5">
                  <Btn kind="secondary" size="sm" onClick={() => copy(l)}><Copy className="h-3.5 w-3.5" aria-hidden />Copy</Btn>
                  <a href={l.path} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg px-2.5 text-[13px] text-muted hover:bg-line-soft">Open</a>
                  <Btn kind="danger" size="sm" onClick={() => revoke(l)}>Stop</Btn>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
