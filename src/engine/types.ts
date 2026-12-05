// Promise Engine types. The engine is pure: no I/O, no Date.now(), no Math.random().

export type Tri = { min: number; likely: number; max: number };
export type Range = { min: number; max: number };

export type DataClass = "REPORTED" | "PUBLIC_REFERENCE" | "ASSUMED" | "OBSERVED";
export interface Meta {
  cls: DataClass;
  source: string;
  confidence: "High" | "Medium" | "Low";
}

export interface StageInput {
  name: string;
  unit: string;                 // what one unit is, e.g. "bowls"
  artisans: number;
  trainees: number;
  rate: Tri;                    // units per artisan per working day
  reject: Range;                // share rejected, one draw per run
  traineeStart: number;         // trainee speed on day 0 as share of full speed
  rampDays: number;             // working days for a trainee to reach full speed
  batchWeekdays?: number[];     // 0 = Monday ... 5 = Saturday. Stage runs only on these days.
  traineeStartIndex?: number;   // working-day index when the trainees start (default 0). Ramp counts from here.
}

export interface MaterialInput {
  name: string;
  stock: number;                // raw pieces on hand
  yield: Range;                 // usable share, one draw per run
  deliveryQty: number;          // one expected delivery
  leadDays: Tri;                // working days until it arrives
}

export interface HubInput {
  name: string;
  component: string;            // what this hub makes for the kit
  attendance: number;           // probability an artisan works on a given day
  rateUncertainty: number;      // per-run team speed multiplier U(1-u, 1+u)
  stages: StageInput[];
  material: MaterialInput;
}

export interface EngineInput {
  hubs: HubInput[];
  packRate: Tri;                // kits per day at the packing desk
  start: string;                // ISO date (YYYY-MM-DD), first possible working day
  deadline: string;             // ISO date
  holidays: string[];
  extraWorkdays: string[];      // Sundays opened as working days
  qty: number;
  threshold: number;            // e.g. 0.8
  n: number;                    // runs
  seed: number;
  horizonDays: number;          // working days simulated
}

/** Frozen actuals for re-promise. Everything here is counted once and not simulated again. */
export interface ActualState {
  todayIndex: number;           // index of today's working day; days before it are done
  packed: number;
  packedHistory?: number[];     // cumulative kits packed at the end of each logged day
  hubs: {
    raw: number;                // usable raw pieces still waiting
    pending: number;            // usable pieces in a delivery not yet arrived
    arrivalDay: number;         // working-day index when the delivery arrives
    buffers: number[];          // units waiting before stage k (index 0 unused), last = finished
    made: number;               // finished good components so far
  }[];
}

export interface EngineOutput {
  days: string[];               // working-day calendar, ISO dates
  deadlineIndex: number;        // last working day on or before the deadline
  deterministic: { kitsByDeadline: number; finishDate: string | null };
  pOnTime: number;              // unrounded
  p50: string | null;
  p80: string | null;
  qSafe: number;
  bottleneck: Record<string, number>;
  kitsByDeadline: Float64Array; // K_r(D)
  mcStdErr: number;
  curves: { p10: number[]; p20: number[]; p50: number[]; p80: number[]; p90: number[]; det: number[] };
  runtimeMs: number;
}
