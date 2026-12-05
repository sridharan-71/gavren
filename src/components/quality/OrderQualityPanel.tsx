"use client";
// Quality tab for one order: spec items, inspect a lot (ISO 2859-1), past lots, delivery, buyer link.
// Mounted by the order detail page as <OrderQualityPanel orderId={…} />.
import { useCallback, useEffect, useState } from "react";
import { Alert, Skeleton } from "@/components/ui";
import type { Delivery, SpecItem } from "@/contracts";
import type { HubSummary, LotView, ShareLinkView, SpecItemsResponse } from "@/server/quality/types";
import { api, errText } from "./api";
import { SpecItemsCard } from "./SpecItemsCard";
import { InspectLotCard } from "./InspectLotCard";
import { LotsCard } from "./LotsCard";
import { DeliveryCard } from "./DeliveryCard";
import { ShareLinksCard } from "./ShareLinksCard";

export interface PanelData { items: SpecItem[]; hubs: HubSummary[]; lots: LotView[]; delivery: Delivery | null; links: ShareLinkView[] }

export function OrderQualityPanel({ orderId }: { orderId: string }) {
  const [data, setData] = useState<PanelData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const q = `orderId=${encodeURIComponent(orderId)}`;
      const [spec, lots, delivery, links] = await Promise.all([
        api<SpecItemsResponse>(`/api/spec-items?${q}`), api<LotView[]>(`/api/inspections?${q}`),
        api<Delivery | null>(`/api/delivery?${q}`), api<ShareLinkView[]>(`/api/share-links?${q}`),
      ]);
      setData({ ...spec, lots, delivery, links });
      setError(null);
    } catch (e) { setError(errText(e)); }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);

  if (error && !data) return <Alert title="Quality data could not be loaded" tone="error">{error}</Alert>;
  if (!data) return <div className="space-y-4"><Skeleton className="h-32" /><Skeleton className="h-64" /></div>;

  return (
    <div className="space-y-5">
      {error && <Alert title="Refresh failed" tone="warn">{error}</Alert>}
      <InspectLotCard orderId={orderId} hubs={data.hubs} items={data.items} onSaved={load} />
      <LotsCard lots={data.lots} onChanged={load} />
      <SpecItemsCard orderId={orderId} hubs={data.hubs} items={data.items} onSaved={load} />
      <div className="grid gap-5 lg:grid-cols-2">
        <DeliveryCard orderId={orderId} delivery={data.delivery} onSaved={load} />
        <ShareLinksCard orderId={orderId} links={data.links} onChanged={load} />
      </div>
    </div>
  );
}
