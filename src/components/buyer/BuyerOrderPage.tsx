// Read-only buyer page body. Server component: renders only BuyerOrderView fields.
import type { BuyerOrderView } from "@/contracts";
import { chanceWords, HUB_COLOR, PromiseMeter, QtyBar } from "@/components/viz";

const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "not set");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "not yet");
const status = (p: number) => (p >= 0.8 ? { word: "On track", cls: "bg-ok-50 text-ok", tone: "ok" as const } : p >= 0.55 ? { word: "Needs watching", cls: "bg-warn-50 text-warn", tone: "warn" as const } : { word: "At risk", cls: "bg-bad-50 text-bad", tone: "bad" as const });

function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="rounded-xl border border-line bg-card p-5 sm:p-6">
      <h2 className="text-[17px] font-semibold text-ink">{title}</h2>
      <div className="mt-4">{children}</div>
      {note && <p className="mt-4 text-[12px] leading-relaxed text-muted">{note}</p>}
    </section>
  );
}

export function BuyerOrderPage({ view }: { view: BuyerOrderView }) {
  const st = view.promise ? status(view.promise.pOnTime) : null;
  const passed = view.inspections.filter((i) => i.result === "accepted").length;
  const failed = view.inspections.filter((i) => i.result === "rejected").length;
  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-8">
      {view.dataOrigin === "synthetic" && (
        <p className="rounded-lg border border-info/20 bg-info-50 px-4 py-2.5 text-[13px] text-info"><b>Synthetic demo data.</b> This order and all figures are illustrative.</p>
      )}

      <header className="pt-2">
        <p className="text-[14px] text-muted">Order progress report from {view.supplierName}</p>
        <h1 className="mt-1 text-[28px] font-semibold leading-tight tracking-tight text-ink">{view.product}</h1>
        <p className="num mt-2 text-[16px] text-ink">{view.qty.toLocaleString("en-IN")} kits, due <b className="font-semibold">{day(view.deadline)}</b></p>
      </header>

      <Section title="Will it arrive on time?" note={view.promise ? `Updated ${when(view.promise.updatedAt)}. This is a forecast from logged production numbers, not a guarantee.` : undefined}>
        {view.promise && st ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <div className="num text-[44px] font-semibold leading-none tracking-tight text-ink">{chanceWords(view.promise.pOnTime)}</div>
              <div className="pb-1">
                <span className={`inline-flex rounded-md px-2 py-0.5 text-[13px] font-semibold ${st.cls}`}>{st.word}</span>
                <div className="mt-1 text-[13px] text-muted">chance the full order arrives by the due date</div>
              </div>
            </div>
            <PromiseMeter p={view.promise.pOnTime} size="sm" tone={st.tone} />
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg bg-bg p-4">
                <dt className="text-[13px] text-muted">Kits that can safely arrive by the due date</dt>
                <dd className="num mt-1 text-2xl font-semibold text-ink">{view.promise.safeQty.toLocaleString("en-IN")} <span className="text-base font-normal text-muted">of {view.qty.toLocaleString("en-IN")}</span></dd>
              </div>
              <div className="rounded-lg bg-bg p-4">
                <dt className="text-[13px] text-muted">Expected to finish</dt>
                <dd className="mt-1 text-lg font-semibold text-ink">{view.promise.p50 ? <>Around {day(view.promise.p50)}<span className="block text-[13px] font-normal text-muted">and very likely by {day(view.promise.p80)}</span></> : "After the current plan window"}</dd>
              </div>
            </dl>
            {view.latestReason && (
              <div className="rounded-lg border-l-4 border-accent bg-accent-50 px-4 py-3">
                <div className="text-[13px] font-semibold text-ink">Latest update from the supplier</div>
                <p className="mt-1 text-[15px] leading-relaxed text-ink">{view.latestReason}</p>
              </div>
            )}
          </div>
        ) : <p className="text-[15px] text-muted">The supplier has not made a delivery promise yet.</p>}
      </Section>

      <Section title="How much is made?" note={`As of ${day(view.progress.asOf)}. Counted from the supplier's daily production log.`}>
        <QtyBar label="Complete kits packed" sub="ready to ship" value={view.progress.packed} total={view.qty} tone="ok" />
        {view.progress.byHub.length > 0 ? (
          <div className="mt-6 border-t border-line-soft pt-5">
            <h3 className="text-[15px] font-semibold text-ink">Parts made so far</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">Each kit needs one part from every workshop. A kit counts as complete only when all parts are ready and it is packed, so these numbers are larger than the kits packed above.</p>
            <div className="mt-4 space-y-4">
              {view.progress.byHub.map((h, i) => <QtyBar key={h.name} color={HUB_COLOR[["A", "B", "C"][i]]} label={h.component} sub={h.name} value={h.madeGood} total={view.qty} />)}
            </div>
          </div>
        ) : <p className="mt-4 text-[15px] text-muted">No production logged yet.</p>}
      </Section>

      <Section title="Did it pass quality checks?" note="Batches are checked with the ISO 2859-1 sampling standard (normal inspection, level II): a set number of pieces is checked from each batch. Any critical defect fails the batch.">
        {view.inspections.length === 0 ? <p className="text-[15px] text-muted">No batches have been checked yet.</p> : (
          <>
            <p className="text-[15px] text-ink">{passed} of {view.inspections.length} batch{view.inspections.length > 1 ? "es" : ""} passed{failed ? `, ${failed} failed` : ""}.</p>
            <ul className="mt-4 space-y-3">
              {view.inspections.map((i, k) => (
                <li key={k} className="rounded-lg border border-line p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`rounded-md px-2 py-0.5 text-[13px] font-semibold ${i.result === "accepted" ? "bg-ok-50 text-ok" : i.result === "rejected" ? "bg-bad-50 text-bad" : "bg-line-soft text-muted"}`}>
                      {i.result === "accepted" ? "Passed" : i.result === "rejected" ? "Failed" : "Pending"}
                    </span>
                    <span className="text-[15px] font-medium text-ink">{i.hubName}</span>
                    <span className="text-[13px] text-muted">{when(i.inspectedAt)}</span>
                  </div>
                  <p className="num mt-1.5 text-[14px] text-muted">{i.sampleSize.toLocaleString("en-IN")} pieces checked from a batch of {i.lotSize.toLocaleString("en-IN")}.</p>
                  {i.photoUrls.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {i.photoUrls.map((u) => (
                        <a key={u} href={u} target="_blank" rel="noreferrer noopener">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={u} alt={`Inspection photo, ${i.hubName}`} loading="lazy" className="h-24 w-24 rounded-lg object-cover ring-1 ring-line" />
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
      <footer className="text-center text-[12px] text-subtle">A read-only page shared by {view.supplierName}. It shows no prices, people or contact details.</footer>
    </div>
  );
}
