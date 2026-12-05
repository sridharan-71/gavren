import type { EngineInput, Meta } from "./types";

// SYNTHETIC DEMO DATA. Not Kottravai data. Same values as the Python reference (scenario.py).

const A = (source = "Placeholder for the demo"): Meta => ({ cls: "ASSUMED", source, confidence: "Low" });

export const demoInput: EngineInput = {
  hubs: [
    {
      name: "Hub A", component: "Coconut-shell bowl", attendance: 0.85, rateUncertainty: 0.1,
      stages: [
        { name: "Cut & clean", unit: "bowls", artisans: 7, trainees: 0, rate: { min: 5, likely: 7, max: 9 }, reject: { min: 0.03, max: 0.08 }, traineeStart: 0.5, rampDays: 20 },
        { name: "Sand & polish", unit: "bowls", artisans: 6, trainees: 0, rate: { min: 6, likely: 8, max: 11 }, reject: { min: 0.02, max: 0.05 }, traineeStart: 0.5, rampDays: 20 },
      ],
      material: { name: "Coconut shells", stock: 1400, yield: { min: 0.85, max: 0.95 }, deliveryQty: 800, leadDays: { min: 3, likely: 6, max: 12 } },
    },
    {
      name: "Hub B", component: "Banana-fibre coaster set", attendance: 0.8, rateUncertainty: 0.1,
      stages: [
        { name: "Weave", unit: "sets", artisans: 12, trainees: 0, rate: { min: 3, likely: 4, max: 5.5 }, reject: { min: 0.04, max: 0.1 }, traineeStart: 0.5, rampDays: 20 },
        { name: "Trim & finish", unit: "sets", artisans: 4, trainees: 0, rate: { min: 10, likely: 14, max: 18 }, reject: { min: 0.01, max: 0.03 }, traineeStart: 0.5, rampDays: 20 },
      ],
      material: { name: "Banana fibre (set lots)", stock: 2000, yield: { min: 0.9, max: 0.97 }, deliveryQty: 0, leadDays: { min: 0, likely: 0, max: 0 } },
    },
    {
      name: "Hub C", component: "Terracotta diya pair", attendance: 0.85, rateUncertainty: 0.1,
      stages: [
        { name: "Mould & dry", unit: "pairs", artisans: 6, trainees: 0, rate: { min: 12, likely: 15, max: 18 }, reject: { min: 0.02, max: 0.04 }, traineeStart: 0.5, rampDays: 20 },
        { name: "Kiln firing", unit: "pairs per firing", artisans: 1, trainees: 0, rate: { min: 350, likely: 400, max: 450 }, reject: { min: 0.05, max: 0.15 }, traineeStart: 0.5, rampDays: 20, batchWeekdays: [2, 5] },
      ],
      material: { name: "Clay (pair lots)", stock: 3000, yield: { min: 0.95, max: 0.99 }, deliveryQty: 0, leadDays: { min: 0, likely: 0, max: 0 } },
    },
  ],
  packRate: { min: 80, likely: 100, max: 120 },
  start: "2026-12-01",
  deadline: "2027-01-20",
  holidays: ["2026-12-25", "2027-01-01", "2027-01-14", "2027-01-15"],
  extraWorkdays: [],
  qty: 1500,
  threshold: 0.8,
  n: 2000,
  seed: 20260120,
  horizonDays: 120,
};

/** Data class of each editable input, keyed by path. Anything not listed is ASSUMED. */
export const demoMeta: Record<string, Meta> = {
  qty: { cls: "ASSUMED", source: "Example order (demo)", confidence: "Low" },
  deadline: { cls: "ASSUMED", source: "Example order (demo)", confidence: "Low" },
  holidays: { cls: "ASSUMED", source: "Common TN holidays: Christmas, New Year, Pongal", confidence: "Medium" },
  "hubs.0.attendance": A("Within the 10-20% daily absence range seen in Indian garment factories (VoxDev); not artisan data"),
  "hubs.1.attendance": A("Set lower for home-based weavers; not measured"),
  "hubs.2.attendance": A("Same as Hub A"),
  "hubs.1.material.yield": A("Fibre yield varies by variety (Shivashankar et al. 2006); value itself is a placeholder"),
  "hubs.2.stages.1.reject": A("Firing breakage can be high in traditional kilns (MGIRI); no usable percentage found"),
};

export function metaFor(meta: Record<string, Meta>, path: string): Meta {
  return meta[path] ?? A();
}

export const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
