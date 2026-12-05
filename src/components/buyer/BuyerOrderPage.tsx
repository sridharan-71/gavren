// Read-only buyer page body. Server component: renders only BuyerOrderView fields.
import type { BuyerOrderView } from "@/contracts";

const pct5 = (p: number) => `${Math.round((p * 100) / 5) * 5}%`; // probabilities shown to the nearest 5% (display rule)
const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "—");

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-card p-5 shadow-[var(--shadow-card)]">
      <h2 className="mb-3 text-[15px] font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export function BuyerOrderPage({ view }: { view: BuyerOrderView }) {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {view.dataOrigin === "synthetic" && (
        <div className="rounded-lg border border-info/20 bg-info-50 px-3.5 py-2 text-[13px] text-info">
          <b>Synthetic demo data</b> — this order and all figures are illustrative.
        </div>
      )}
      <header>
        <div className="text-[13px] text-muted">Order status from {view.supplierName}</div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{view.product}</h1>
        <div className="mt-1 text-sm text-muted num">{view.qty.toLocaleString("en-IN")} pieces · due {day(view.deadline)}</div>
      </header>

      <Box title="Delivery promise">
        {view.promise ? (
          <div className="space-y-2 text-sm">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-bg p-3"><div className="text-[12px] text-muted">Chance of full order by the due date</div><div className="text-2xl font-semibold num">{pct5(view.promise.pOnTime)}</div></div>
              <div className="rounded-lg bg-bg p-3"><div className="text-[12px] text-muted">Safe quantity by the due date</div><div className="text-2xl font-semibold num">{view.promise.safeQty.toLocaleString("en-IN")}</div></div>
              <div className="rounded-lg bg-bg p-3"><div className="text-[12px] text-muted">Expected finish (likely – safe)</div><div className="text-base font-semibold">{view.promise.p50 ? `${day(view.promise.p50)} – ${day(view.promise.p80)}` : "Not within plan"}</div></div>
            </div>
            {view.latestReason && <p className="text-[13px] text-muted">Latest update: {view.latestReason}</p>}
            <p className="text-[12px] text-subtle">Updated {when(view.promise.updatedAt)}. A forecast from production data, not a guarantee.</p>
          </div>
        ) : <p className="text-sm text-muted">No promise has been made yet.</p>}
      </Box>

      <Box title="Progress">
        <div className="mb-3 text-sm num">Packed and ready: <b>{view.progress.packed.toLocaleString("en-IN")}</b> of {view.qty.toLocaleString("en-IN")}</div>
        {view.progress.byHub.length > 0 ? (
          <ul className="space-y-2">
            {view.progress.byHub.map((h) => (
              <li key={h.name} className="text-sm">
                <div className="flex justify-between"><span>{h.name} · <span className="text-muted">{h.component}</span></span><span className="num">{h.madeGood.toLocaleString("en-IN")} good</span></div>
                <div className="mt-1 h-2 rounded bg-line-soft"><div className="h-2 rounded bg-accent" style={{ width: `${Math.min(100, (h.madeGood / Math.max(1, view.qty)) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">No production logged yet.</p>}
        <p className="mt-3 text-[12px] text-subtle">As of {day(view.progress.asOf)}.</p>
      </Box>

      <Box title="Quality inspections">
        {view.inspections.length === 0 ? <p className="text-sm text-muted">No lots inspected yet.</p> : (
          <ul className="space-y-3">
            {view.inspections.map((i, k) => (
              <li key={k} className="rounded-lg border border-line p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${i.result === "accepted" ? "bg-ok-50 text-ok ring-ok/20" : i.result === "rejected" ? "bg-bad-50 text-bad ring-bad/20" : "bg-line-soft text-muted ring-line"}`}>{i.result}</span>
                  <span>{i.hubName}</span>
                  <span className="text-muted num">· lot {i.lotSize.toLocaleString("en-IN")}, {i.sampleSize} checked · {when(i.inspectedAt)}</span>
                </div>
                {i.photoUrls.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {i.photoUrls.map((u) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer noopener">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt="Inspection photo" loading="lazy" className="h-24 w-24 rounded-lg object-cover ring-1 ring-line" />
                      </a>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-[12px] text-subtle">Lots are sampled using ISO 2859-1 (single sampling, normal inspection, level II). Any critical defect rejects a lot.</p>
      </Box>
      <footer className="pb-6 text-center text-[12px] text-subtle">Read-only view shared by {view.supplierName}.</footer>
    </div>
  );
}
