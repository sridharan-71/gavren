import { pageSession, orNotFound } from "@/server/core/page";
import { getOrder } from "@/server/core/orders";
import { getConfig, orderInput } from "@/server/core/config";
import { listLogs } from "@/server/core/logs";
import { todayIST } from "@/server/core/util";
import { orderRef } from "@/contracts";
import { LogEntry } from "@/components/core/LogEntry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function LogOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { s, db } = await pageSession(`/log/${id}`);
  const order = await orNotFound(getOrder(db, s.enterpriseId, id));
  const cfg = await getConfig(db, s.enterpriseId);
  const logs = await listLogs(db, s.enterpriseId, id);
  return <LogEntry order={order} refText={orderRef(order.id)} input={orderInput(cfg.input, order)} logs={logs} today={todayIST()} />;
}
