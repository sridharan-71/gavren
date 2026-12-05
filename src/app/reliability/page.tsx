import type { Metadata } from "next";
import { ReliabilityView } from "@/components/reliability/ReliabilityView";

export const metadata: Metadata = { title: "Reliability record · GAVREN" };

export default function ReliabilityPage() {
  return <ReliabilityView />;
}
