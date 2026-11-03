import { describe, expect, it } from "vitest";
import { fyQuarterOf, inOneQuarter, nextQuarterStart, quarterLabel } from "@/lib/core/quarter";

describe("fyQuarterOf", () => {
  it("labels the quarter with the Indian financial year", () => {
    expect(fyQuarterOf("2027-01-15")).toEqual({ fy: "2026-27", q: 4, label: "Q4 FY2026-27 (Jan–Mar 2027)", start: "2027-01-01", end: "2027-03-31" });
    expect(fyQuarterOf("2026-11-03")).toEqual({ fy: "2026-27", q: 3, label: "Q3 FY2026-27 (Oct–Dec 2026)", start: "2026-10-01", end: "2026-12-31" });
    expect(fyQuarterOf("2026-05-20")).toMatchObject({ fy: "2026-27", q: 1, start: "2026-04-01", end: "2026-06-30" });
    expect(fyQuarterOf("2026-08-01")).toMatchObject({ fy: "2026-27", q: 2, start: "2026-07-01", end: "2026-09-30" });
  });

  it("handles the boundary days", () => {
    expect(fyQuarterOf("2027-03-31")).toMatchObject({ fy: "2026-27", q: 4 });
    expect(fyQuarterOf("2027-04-01")).toMatchObject({ fy: "2027-28", q: 1 });
    expect(fyQuarterOf("2026-06-30")).toMatchObject({ q: 1 });
    expect(fyQuarterOf("2026-07-01")).toMatchObject({ q: 2 });
    expect(fyQuarterOf("2026-09-30")).toMatchObject({ q: 2 });
    expect(fyQuarterOf("2026-10-01")).toMatchObject({ q: 3 });
    expect(fyQuarterOf("2026-12-31")).toMatchObject({ fy: "2026-27", q: 3 });
    expect(fyQuarterOf("2027-01-01")).toMatchObject({ fy: "2026-27", q: 4 });
  });

  it("pads the second year across a century", () => {
    expect(fyQuarterOf("2099-04-01").fy).toBe("2099-00");
    expect(fyQuarterOf("2008-04-01").fy).toBe("2008-09");
  });

  it("rejects non-dates", () => {
    expect(() => fyQuarterOf("2026-02-30")).toThrow(RangeError);
    expect(() => fyQuarterOf("tomorrow")).toThrow(RangeError);
  });
});

describe("quarter helpers", () => {
  it("gives the short label stored on windows", () => {
    expect(quarterLabel("2027-02-10")).toBe("Q4 FY2026-27");
    expect(quarterLabel("2026-04-01")).toBe("Q1 FY2026-27");
  });
  it("checks that dates stay in one quarter", () => {
    expect(inOneQuarter(["2027-03-29", "2027-03-30", "2027-03-31"])).toBe(true);
    expect(inOneQuarter(["2027-03-31", "2027-04-01"])).toBe(false);
    expect(inOneQuarter([])).toBe(true);
  });
  it("finds the next quarter's first day", () => {
    expect(nextQuarterStart("2027-03-10")).toBe("2027-04-01");
    expect(nextQuarterStart("2026-12-31")).toBe("2027-01-01");
  });
});
