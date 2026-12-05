import { pageSession, orNotFound } from "@/server/core/page";
import { getOrderDetail } from "@/server/core/detail";
import { todayIST } from "@/server/core/util";
import { OrderView } from "@/components/core/OrderView";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { s, db } = await pageSession(`/orders/${id}`);
  const detail = await orNotFound(getOrderDetail(db, s.enterpriseId, id));
  return <OrderView detail={detail} today={todayIST()} />;
}
