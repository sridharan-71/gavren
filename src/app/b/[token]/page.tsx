import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/server/db/client";
import { buildBuyerView } from "@/server/quality/buyerView";
import { BuyerOrderPage } from "@/components/buyer/BuyerOrderPage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Order status", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** Public read-only buyer page. Unknown, expired or revoked tokens get the same neutral 404. */
export default async function BuyerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await buildBuyerView(await getDb(), token);
  if (!view) notFound();
  return <BuyerOrderPage view={view} />;
}
