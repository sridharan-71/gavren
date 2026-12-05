import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { PageHeader } from "@/components/ui";
import { OrderQualityPanel } from "@/components/quality/OrderQualityPanel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Inspect · GAVREN" };

/** Hub inspection: pick an active order, then inspect lots for it. */
export default async function InspectPage({ searchParams }: { searchParams: Promise<{ orderId?: string }> }) {
  const session = await getSession();
  if (!session) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <h1 className="text-xl font-semibold">Please sign in</h1>
        <p className="mt-2 text-sm text-muted">Inspections are for enterprise staff.</p>
        <Link href="/login" className="mt-4 inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-white">Sign in</Link>
      </div>
    );
  }
  const { orderId } = await searchParams;
  const orders = (await (await getDb()).query<{ id: string; product: string; buyerName: string; qty: number; deadline: string; status: string; dataOrigin: string }>(
    `select id, product, buyer_name as "buyerName", qty, to_char(deadline,'YYYY-MM-DD') as deadline, status, data_origin as "dataOrigin"
       from orders where enterprise_id = $1 and status in ('promised','in_production','delivered') order by (status = 'delivered'), deadline limit 50`, [session.enterpriseId])).rows;
  const current = orders.find((o) => o.id === orderId);

  return (
    <div className="space-y-5">
      <PageHeader title="Inspect" subtitle={current ? `${current.product} · ${current.qty} pieces · due ${current.deadline}` : "Choose an order to inspect lots, record delivery and share a buyer link."} />
      {orders.length === 0 && <p className="text-sm text-muted">No promised orders yet.</p>}
      <nav aria-label="Orders" className="flex gap-2 overflow-x-auto pb-1">
        {orders.map((o) => (
          <Link key={o.id} href={`/inspect?orderId=${o.id}`} aria-current={o.id === orderId ? "page" : undefined}
            className={`flex min-h-11 shrink-0 flex-col justify-center rounded-lg border px-3 py-1.5 text-[13px] ${o.id === orderId ? "border-accent bg-accent-50 text-accent-600" : "border-line bg-white text-ink hover:bg-bg"}`}>
            <span className="font-medium">{o.product}</span>
            <span className="text-[11px] text-muted">{o.buyerName} · due {o.deadline}{o.status === "delivered" ? " · delivered" : ""}{o.dataOrigin === "synthetic" ? " · synthetic" : ""}</span>
          </Link>
        ))}
      </nav>
      {current && <OrderQualityPanel key={current.id} orderId={current.id} />}
    </div>
  );
}
