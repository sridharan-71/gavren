import { describe, it, expect } from "vitest";
import { classPlan, codeLetter, CODE_LETTERS, judgeLot, planInspection, SAMPLE_SIZE } from "./aql";

// Effective plans after following the arrows (n, Ac, Re), as listed in
// https://cleartoload.com/guides/aql-sampling-explained/ (level II, normal, single sampling).
const EXPECTED: Record<string, Record<string, [number, number, number]>> = {
  "1": { A: [13, 0, 1], B: [13, 0, 1], C: [13, 0, 1], D: [13, 0, 1], E: [13, 0, 1], F: [13, 0, 1], G: [50, 1, 2], H: [50, 1, 2], J: [80, 2, 3], K: [125, 3, 4], L: [200, 5, 6], M: [315, 7, 8] },
  "2.5": { A: [5, 0, 1], B: [5, 0, 1], C: [5, 0, 1], D: [5, 0, 1], E: [20, 1, 2], F: [20, 1, 2], G: [32, 2, 3], H: [50, 3, 4], J: [80, 5, 6], K: [125, 7, 8], L: [200, 10, 11], M: [315, 14, 15] },
  "4": { A: [3, 0, 1], B: [3, 0, 1], C: [3, 0, 1], D: [13, 1, 2], E: [13, 1, 2], F: [20, 2, 3], G: [32, 3, 4], H: [50, 5, 6], J: [80, 7, 8], K: [125, 10, 11], L: [200, 14, 15], M: [315, 21, 22] },
};

describe("ISO 2859-1 Table I (level II code letters)", () => {
  it("maps every range boundary to the right letter", () => {
    const expected = [[2, 8, "A"], [9, 15, "B"], [16, 25, "C"], [26, 50, "D"], [51, 90, "E"], [91, 150, "F"], [151, 280, "G"], [281, 500, "H"], [501, 1200, "J"], [1201, 3200, "K"], [3201, 10000, "L"], [10001, 35000, "M"]];
    expect(CODE_LETTERS).toEqual(expected);
    for (const [lo, hi, l] of expected) {
      expect(codeLetter(lo as number)).toBe(l);
      expect(codeLetter(hi as number)).toBe(l);
      if ((lo as number) > 2) expect(codeLetter((lo as number) - 1)).not.toBe(l);
    }
  });
  it("has the standard sample sizes per letter", () => {
    expect(SAMPLE_SIZE).toEqual({ A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80, K: 125, L: 200, M: 315 });
  });
  it("rejects lot sizes outside 2..35,000 and non-integers", () => {
    for (const bad of [0, 1, 35001, 2.5, -4, NaN]) expect(() => codeLetter(bad)).toThrow(RangeError);
  });
});

describe("ISO 2859-1 Table II-A with arrows", () => {
  for (const aql of [1, 2.5, 4] as const) {
    it(`AQL ${aql}: every letter resolves to the published plan`, () => {
      for (const [letter, [n, ac, re]] of Object.entries(EXPECTED[String(aql)])) {
        const p = classPlan(letter as "A", aql);
        expect([p.sampleSize, p.accept, p.reject], `${letter} @ ${aql}`).toEqual([n, ac, re]);
        expect(p.reject).toBe(p.accept + 1);
      }
    });
  }
  it("matches the task's reference points (AQL 2.5)", () => {
    const at = (lot: number) => planInspection(lot, { major: 2.5, minor: 2.5 });
    for (const lot of [1201, 2000, 3200]) expect(at(lot)).toMatchObject({ codeLetter: "K", sampleSize: 125, accept: { major: 7 }, reject: { major: 8 } });
    expect(at(3201)).toMatchObject({ codeLetter: "L", sampleSize: 200, accept: { major: 10 }, reject: { major: 11 } });
    expect(at(1200)).toMatchObject({ codeLetter: "J", sampleSize: 80, accept: { major: 5 }, reject: { major: 6 } });
    expect(at(500)).toMatchObject({ codeLetter: "H", sampleSize: 50, accept: { major: 3 }, reject: { major: 4 } });
  });
  it("follows an up arrow (F @ 1.0 → E, n=13) and a down arrow (G @ 1.0 → H, n=50)", () => {
    expect(classPlan("F", 1)).toMatchObject({ letter: "E", sampleSize: 13, accept: 0, reject: 1, viaArrow: true });
    expect(classPlan("G", 1)).toMatchObject({ letter: "H", sampleSize: 50, accept: 1, reject: 2, viaArrow: true });
    expect(classPlan("D", 4)).toMatchObject({ letter: "E", sampleSize: 13, accept: 1, reject: 2, viaArrow: true });
    expect(classPlan("C", 4)).toMatchObject({ letter: "B", sampleSize: 3, accept: 0, reject: 1, viaArrow: true });
    expect(classPlan("K", 2.5).viaArrow).toBe(false);
  });
});

describe("planInspection", () => {
  it("returns the contract shape with critical zero tolerance labelled as enterprise policy", () => {
    const p = planInspection(2000, { major: 2.5, minor: 4 });
    expect(p).toMatchObject({
      standard: "ISO 2859-1 single sampling, normal inspection", level: "II", lotSize: 2000, codeLetter: "K", sampleSize: 125,
      aql: { major: 2.5, minor: 4 }, accept: { critical: 0, major: 7, minor: 10 }, reject: { critical: 1, major: 8, minor: 11 },
      criticalPolicy: "zero tolerance (enterprise policy, not from the ISO table)",
    });
    expect(p.notes).toEqual([]);
  });
  it("uses the larger sample when major and minor plans differ, keeping each class's Ac/Re", () => {
    const p = planInspection(100, { major: 1, minor: 4 }); // F: major → E n=13 0/1; minor F n=20 2/3
    expect(p.sampleSize).toBe(20);
    expect(p.accept).toMatchObject({ major: 0, minor: 2 });
    expect(p.notes.some((n) => n.includes("larger (20)"))).toBe(true);
  });
  it("switches to 100% inspection when the sample is at least the lot", () => {
    expect(planInspection(2, { major: 2.5, minor: 4 }).sampleSize).toBe(2);       // n would be 5
    expect(planInspection(5, { major: 2.5, minor: 2.5 }).sampleSize).toBe(5);     // n = 5 = lot
    expect(planInspection(12, { major: 1, minor: 1 }).sampleSize).toBe(12);       // n would be 13
    expect(planInspection(13, { major: 1, minor: 1 }).sampleSize).toBe(13);
    expect(planInspection(14, { major: 1, minor: 1 }).sampleSize).toBe(13);
    expect(planInspection(6, { major: 2.5, minor: 2.5 }).sampleSize).toBe(5);
    expect(planInspection(12, { major: 1, minor: 1 }).notes.join(" ")).toContain("100% inspection");
  });
  it("never samples more than the lot or less than the published n", () => {
    for (let lot = 2; lot <= 35000; lot += lot < 400 ? 1 : 97) {
      for (const major of [1, 2.5, 4] as const) for (const minor of [1, 2.5, 4] as const) {
        const p = planInspection(lot, { major, minor });
        expect(p.sampleSize).toBeLessThanOrEqual(lot);
        expect(p.sampleSize).toBe(Math.min(lot, Math.max(p.classPlans.major.sampleSize, p.classPlans.minor.sampleSize)));
      }
    }
  });
  it("rejects unsupported AQL values", () => {
    expect(() => planInspection(100, { major: 0.65 as 1, minor: 4 })).toThrow(RangeError);
  });
});

describe("judgeLot", () => {
  const plan = planInspection(2000, { major: 2.5, minor: 4 }); // n=125, major 7/8, minor 10/11
  it("accepts at the accept numbers and rejects at the reject numbers", () => {
    expect(judgeLot(plan, { critical: 0, major: 7, minor: 10 }).result).toBe("accepted");
    expect(judgeLot(plan, { critical: 0, major: 8, minor: 0 }).result).toBe("rejected");
    expect(judgeLot(plan, { critical: 0, major: 0, minor: 11 }).result).toBe("rejected");
    expect(judgeLot(plan, { critical: 0, major: 0, minor: 0 }).result).toBe("accepted");
  });
  it("rejects on a single critical defect (enterprise policy) and explains every class", () => {
    const j = judgeLot(plan, { critical: 1, major: 0, minor: 0 });
    expect(j.result).toBe("rejected");
    expect(j.reasons).toHaveLength(3);
    expect(j.reasons[0]).toContain("zero tolerance");
    expect(j.reasons[1]).toContain("accept up to 7");
  });
  it("lists every failing class", () => {
    const j = judgeLot(plan, { critical: 0, major: 8, minor: 11 });
    expect(j.reasons.filter((r) => r.includes("reject at"))).toHaveLength(2);
  });
  it("rejects impossible counts", () => {
    expect(() => judgeLot(plan, { critical: 0, major: 100, minor: 26 })).toThrow(RangeError);
    expect(() => judgeLot(plan, { critical: -1, major: 0, minor: 0 })).toThrow(RangeError);
    expect(() => judgeLot(plan, { critical: 0, major: 1.5, minor: 0 })).toThrow(RangeError);
  });
  it("works on 100% inspection plans", () => {
    const p = planInspection(3, { major: 2.5, minor: 4 }); // n=3, major 0/1 (C), minor 0/1 (B)
    expect(p.sampleSize).toBe(3);
    expect(judgeLot(p, { critical: 0, major: 0, minor: 0 }).result).toBe("accepted");
    expect(judgeLot(p, { critical: 0, major: 0, minor: 1 }).result).toBe("rejected");
  });
});
