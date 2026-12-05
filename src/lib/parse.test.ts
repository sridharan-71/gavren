import { expect, test } from "vitest";
import { parseRules } from "./parse";

test("reads quantity, deadline and customer from a buyer message", () => {
  const r = parseRules("Hi, we'd like 1,500 gift sets, same as the sample, delivered by 20 Jan 2027. Can you confirm? - Priya, Northwind Corporate Gifts", "2026-12-01");
  expect(r.qty).toBe(1500);
  expect(r.deadline).toBe("2027-01-20");
  expect(r.customer).toBe("Priya, Northwind Corporate Gifts");
});
test("handles 2k and month-first dates, rolling to next year", () => {
  const r = parseRules("Need 2k hampers by March 5", "2026-12-01");
  expect(r.qty).toBe(2000);
  expect(r.deadline).toBe("2027-03-05");
});
