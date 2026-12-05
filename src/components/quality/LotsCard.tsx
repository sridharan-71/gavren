"use client";
import { ClipboardCheck } from "lucide-react";
import { Badge, Card, Disclosure, EmptyState } from "@/components/ui";
import type { LotView } from "@/server/quality/types";
import { fmtDateTime } from "./api";
import { PhotoUpload } from "./PhotoUpload";
import { SEV_TONE } from "./SpecItemsCard";

export function LotsCard({ lots, onChanged }: { lots: LotView[]; onChanged: () => void }) {
  return (
    <Card title="Batches checked" subtitle="Newest first. Each result follows the sampling plan shown when it was checked." pad={lots.length === 0}>
      {lots.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title="No lots inspected yet" text="Inspect a lot at the hub before it ships." />
      ) : (
        <ul className="space-y-3 p-4">
          {lots.map((l) => (
            <li key={l.id}>
              <Disclosure
                title={<span className="flex flex-wrap items-center gap-2">
                  <Badge tone={l.result === "accepted" ? "ok" : l.result === "rejected" ? "bad" : "neutral"}>{l.result === "accepted" ? "Passed" : l.result === "rejected" ? "Failed" : "Pending"}</Badge>
                  {l.hubName}: {l.plan.sampleSize} checked from a batch of {l.plan.lotSize}
                  {l.dataOrigin === "synthetic" && <Badge tone="info">Synthetic demo data</Badge>}
                </span>}
                subtitle={<span className="num">{fmtDateTime(l.inspectedAt)} · Critical {l.counts.critical} · Major {l.counts.major} · Minor {l.counts.minor} · {l.photoIds.length} photo{l.photoIds.length === 1 ? "" : "s"}</span>}>
                <div className="space-y-3 text-sm">
                  <div className="text-[13px] text-muted">{l.plan.standard}, level {l.plan.level}, code letter {l.plan.codeLetter}. Major AQL {l.plan.aql.major.toFixed(1)} (accept ≤ {l.plan.accept.major}), minor AQL {l.plan.aql.minor.toFixed(1)} (accept ≤ {l.plan.accept.minor}). Critical: {l.plan.criticalPolicy}.</div>
                  {l.reasons.length > 0 && <ul className="list-disc space-y-0.5 pl-5">{l.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
                  {l.findings.some((f) => f.count > 0) && (
                    <ul className="space-y-1">{l.findings.filter((f) => f.count > 0).map((f) => (
                      <li key={f.id} className="flex items-center gap-2"><Badge tone={SEV_TONE[f.severity]}>{f.severity}</Badge>{f.label}: <b className="num">{f.count}</b>{f.note && <span className="text-muted">— {f.note}</span>}</li>
                    ))}</ul>
                  )}
                  {l.photoIds.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {l.photoIds.map((id) => (
                        <a key={id} href={`/api/photos/${id}`} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/photos/${id}`} alt="Inspection photo" loading="lazy" className="h-20 w-20 rounded-lg object-cover ring-1 ring-line" />
                        </a>
                      ))}
                    </div>
                  )}
                  <div className="text-[12px] text-subtle">Recorded by: {l.inspectorLabel}</div>
                  <PhotoUpload lot={l} onUploaded={onChanged} />
                </div>
              </Disclosure>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
