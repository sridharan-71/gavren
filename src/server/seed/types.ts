/** Ids produced by the core seed (Session A) and consumed by the quality seed (Session B). */
export interface CoreSeedIds {
  enterpriseId: string;
  hubs: Record<"A" | "B" | "C", string>;
  /** The live demo order (in production, with logs and a re-promise). */
  liveOrderId: string;
  /** Older orders that are finished and ready for delivery/reliability records. */
  closedOrderIds: string[];
}
