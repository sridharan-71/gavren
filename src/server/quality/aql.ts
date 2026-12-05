// Acceptance sampling for hub inspection. Pure: no I/O.
//
// Standard: ISO 2859-1 (identical in content to ANSI/ASQ Z1.4 and MIL-STD-105E) — single sampling plans,
// normal inspection, general inspection level II, AQL 1.0 / 2.5 / 4.0 (nonconforming items).
//
// Sources used to check every value below (the standard itself is paywalled):
//  - Table I (lot size -> code letter, level II) and code letter -> sample size:
//      https://www.apparelsearch.com/quality/aql/4.0_aql_clothing_inspection_apparel.htm (Table I, levels I/II/III)
//      https://scanerp.pro/aql/                (Table I, level II)
//      https://www.qcadvisor.com/wp-content/uploads/2023/05/AQL-QCADVISOR.pdf (lot size -> level II sample size)
//  - Table II-A (Ac/Re and arrows) for AQL 1.0 / 2.5 / 4.0, code letters A..M:
//      https://cleartoload.com/guides/aql-sampling-explained/  (full A..Q, arrows already resolved to n and Ac/Re)
//      https://scanerp.pro/aql/                (H..M rows: 50/80/125/200/315 for AQL 1.0, 2.5, 4.0)
//      https://www.qima.vn/aql-acceptable-quality-limit (archived; lot 4,000 -> L, n=200, AQL 2.5 -> Ac 10)
//    The arrow cells (small lots, letters A..G) also follow the master table's diagonal structure:
//    in every AQL column the 0/1 plan is followed by "up" then "down" arrows, then 1/2, 2/3, 3/4, 5/6, 7/8,
//    10/11, 14/15, 21/22. Two simplified secondary charts disagree on a few small-lot cells
//    (ifactoryapp.com shows no "up" arrows; apparelsearch.com shows D/AQL 4.0 as n=3 0/1); we follow the
//    cleartoload.com table, which matches the standard's structure.
//
// Rules from the standard's Table II-A footnotes:
//  - "down" arrow: use the first sampling plan below the arrow (and its sample size).
//  - "up" arrow:   use the first sampling plan above the arrow (and its sample size).
//  - If the sample size equals or exceeds the lot size, carry out 100% inspection.
//
// Enterprise policies (NOT from the ISO table, labelled as such in the plan):
//  - Critical defects: zero tolerance (accept 0, reject 1) on every lot.
//  - If major and minor plans give different sample sizes, the larger sample size is inspected for both
//    classes and each class keeps its own Ac/Re. This is stricter than the separate plans (more pieces
//    are checked against the same acceptance number), so it never makes acceptance easier.

import type { AqlValue, InspectionPlan } from "@/contracts";
import type { InspectionPlanDetail, ClassPlan, DefectCounts, Judgement } from "./types";

export const AQL_VALUES: readonly AqlValue[] = [1.0, 2.5, 4.0];
export const STANDARD = "ISO 2859-1 single sampling, normal inspection" as const;
export const CRITICAL_POLICY = "zero tolerance (enterprise policy, not from the ISO table)" as const;

type Letter = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "J" | "K" | "L" | "M";
type Cell = readonly [ac: number, re: number] | "down" | "up";

/** ISO 2859-1 Table I, general inspection level II, lot sizes 2..35,000. [lowest lot size, highest, letter] */
export const CODE_LETTERS: readonly (readonly [number, number, Letter])[] = [
  [2, 8, "A"], [9, 15, "B"], [16, 25, "C"], [26, 50, "D"], [51, 90, "E"], [91, 150, "F"],
  [151, 280, "G"], [281, 500, "H"], [501, 1200, "J"], [1201, 3200, "K"], [3201, 10000, "L"], [10001, 35000, "M"],
];
export const MAX_LOT = 35000;

/** ISO 2859-1 Table II-A: code letter -> sample size, and Ac/Re (or arrow) per AQL. */
const LETTERS: readonly Letter[] = ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "L", "M"];
export const SAMPLE_SIZE: Readonly<Record<Letter, number>> = { A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80, K: 125, L: 200, M: 315 };
const D = "down", U = "up";
export const MASTER: Readonly<Record<"1" | "2.5" | "4", readonly Cell[]>> = {
  //        A  B  C  D  E       F       G       H       J       K       L        M
  "1":   [D, D, D, D, [0, 1], U,      D,      [1, 2], [2, 3], [3, 4], [5, 6],  [7, 8]],
  "2.5": [D, D, [0, 1], U, D,   [1, 2], [2, 3], [3, 4], [5, 6], [7, 8], [10, 11], [14, 15]],
  "4":   [D, [0, 1], U, D, [1, 2], [2, 3], [3, 4], [5, 6], [7, 8], [10, 11], [14, 15], [21, 22]],
};

export function codeLetter(lotSize: number): Letter {
  if (!Number.isInteger(lotSize) || lotSize < 2 || lotSize > MAX_LOT) throw new RangeError(`Lot size must be a whole number from 2 to ${MAX_LOT}.`);
  return CODE_LETTERS.find(([lo, hi]) => lotSize >= lo && lotSize <= hi)![2];
}

/** Follows the arrows from the lot's code letter to the plan used for one AQL column. */
export function classPlan(letter: Letter, aql: AqlValue): ClassPlan {
  const col = MASTER[String(aql) as "1" | "2.5" | "4"];
  if (!col) throw new RangeError(`AQL ${aql} is not supported. Use 1.0, 2.5 or 4.0.`);
  let i = LETTERS.indexOf(letter);
  const start = i;
  for (let guard = 0; guard < LETTERS.length; guard++) {
    const cell = col[i];
    if (cell === "down") i++;
    else if (cell === "up") i--;
    else return { aql, letter: LETTERS[i], sampleSize: SAMPLE_SIZE[LETTERS[i]], accept: cell[0], reject: cell[1], viaArrow: i !== start };
    if (i < 0 || i >= LETTERS.length) break;
  }
  throw new Error(`No plan found for code letter ${letter} at AQL ${aql}`); // unreachable with the table above
}

/** Builds the inspection plan for one lot. Throws RangeError for a lot size outside 2..35,000 or an unsupported AQL. */
export function planInspection(lotSize: number, aql: { major: AqlValue; minor: AqlValue }): InspectionPlanDetail {
  const letter = codeLetter(lotSize);
  const major = classPlan(letter, aql.major);
  const minor = classPlan(letter, aql.minor);
  const notes: string[] = [];
  let n = Math.max(major.sampleSize, minor.sampleSize);
  if (major.viaArrow) notes.push(`Major (AQL ${fmtAql(aql.major)}): no plan at letter ${letter}; the table arrow points to letter ${major.letter} (n=${major.sampleSize}).`);
  if (minor.viaArrow) notes.push(`Minor (AQL ${fmtAql(aql.minor)}): no plan at letter ${letter}; the table arrow points to letter ${minor.letter} (n=${minor.sampleSize}).`);
  if (major.sampleSize !== minor.sampleSize) notes.push(`Major and minor plans use different sample sizes; the larger (${n}) is inspected for both (enterprise policy, stricter than the separate plans).`);
  if (n >= lotSize) {
    n = lotSize;
    notes.push("Sample size is at least the lot size, so every piece is inspected (100% inspection).");
  }
  const plan: InspectionPlan = {
    standard: STANDARD, level: "II", lotSize, codeLetter: letter, sampleSize: n,
    aql: { major: aql.major, minor: aql.minor },
    accept: { critical: 0, major: major.accept, minor: minor.accept },
    reject: { critical: 1, major: major.reject, minor: minor.reject },
    criticalPolicy: CRITICAL_POLICY,
  };
  return { ...plan, classPlans: { major, minor }, notes };
}

/** Decides a lot. Counts are defective pieces in the sample, each piece counted once under its most serious defect. */
export function judgeLot(plan: InspectionPlan, counts: DefectCounts): Judgement {
  for (const k of ["critical", "major", "minor"] as const) {
    const v = counts[k];
    if (!Number.isInteger(v) || v < 0) throw new RangeError(`The ${k} count must be a whole number of 0 or more.`);
  }
  const total = counts.critical + counts.major + counts.minor;
  if (total > plan.sampleSize) throw new RangeError(`${total} defective pieces were entered but only ${plan.sampleSize} pieces are in the sample. Count each faulty piece once, under its most serious defect.`);
  const reasons: string[] = [];
  let rejected = false;
  if (counts.critical >= plan.reject.critical) { rejected = true; reasons.push(`${counts.critical} critical defect${counts.critical === 1 ? "" : "s"} found. Critical defects have zero tolerance (enterprise policy).`); }
  else reasons.push("No critical defects (zero tolerance, enterprise policy).");
  for (const k of ["major", "minor"] as const) {
    const label = k === "major" ? "Major" : "Minor";
    const c = counts[k], ac = plan.accept[k], re = plan.reject[k];
    if (c >= re) { rejected = true; reasons.push(`${label}: ${c} found, reject at ${re} or more (AQL ${fmtAql(plan.aql[k])}, sample ${plan.sampleSize}).`); }
    else reasons.push(`${label}: ${c} found, accept up to ${ac} (AQL ${fmtAql(plan.aql[k])}, sample ${plan.sampleSize}).`);
  }
  return { result: rejected ? "rejected" : "accepted", reasons };
}

export const fmtAql = (a: number) => a.toFixed(1);
