import type { EngineInput } from "@/engine/types";

export interface Field { path: string; label: string; group: string; unit: string; kind: "int" | "num" | "share" | "tri" | "range" | "weekdays" }

/** Every editable input, with its path. Used by the setup table and the input-quality count. */
export function fields(i: EngineInput): Field[] {
  const f: Field[] = [];
  i.hubs.forEach((h, hi) => {
    const g = `${h.name}: ${h.component}`;
    f.push({ path: `hubs.${hi}.attendance`, label: "Daily attendance", group: g, unit: "share of artisans", kind: "share" });
    f.push({ path: `hubs.${hi}.rateUncertainty`, label: "Team speed uncertainty (+/-)", group: g, unit: "share", kind: "share" });
    h.stages.forEach((s, si) => {
      f.push({ path: `hubs.${hi}.stages.${si}.artisans`, label: `${s.name}: trained artisans`, group: g, unit: s.batchWeekdays?.length ? "kilns/crews" : "people", kind: "int" });
      if (!s.batchWeekdays?.length) f.push({ path: `hubs.${hi}.stages.${si}.trainees`, label: `${s.name}: trainees`, group: g, unit: "people", kind: "int" });
      f.push({ path: `hubs.${hi}.stages.${si}.rate`, label: `${s.name}: output`, group: g, unit: s.batchWeekdays?.length ? `${s.unit}` : `${s.unit} per artisan-day`, kind: "tri" });
      f.push({ path: `hubs.${hi}.stages.${si}.reject`, label: `${s.name}: reject rate`, group: g, unit: "share", kind: "range" });
      if (s.batchWeekdays?.length) f.push({ path: `hubs.${hi}.stages.${si}.batchWeekdays`, label: `${s.name}: runs on`, group: g, unit: "weekdays", kind: "weekdays" });
    });
    f.push({ path: `hubs.${hi}.material.stock`, label: `${h.material.name}: on hand`, group: g, unit: "pieces", kind: "int" });
    f.push({ path: `hubs.${hi}.material.yield`, label: `${h.material.name}: usable share`, group: g, unit: "share", kind: "range" });
    f.push({ path: `hubs.${hi}.material.deliveryQty`, label: `${h.material.name}: next delivery`, group: g, unit: "pieces", kind: "int" });
    if (h.material.deliveryQty > 0) f.push({ path: `hubs.${hi}.material.leadDays`, label: `${h.material.name}: delivery lead time`, group: g, unit: "working days", kind: "tri" });
  });
  f.push({ path: "packRate", label: "Packing desk output", group: "Packing & calendar", unit: "kits per day", kind: "tri" });
  return f;
}
