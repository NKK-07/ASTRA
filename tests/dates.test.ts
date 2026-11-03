import { describe, expect, it } from "vitest";
import { addDaysISO, daysBetween, isISODate, istDate } from "@/lib/core/dates";

describe("istDate", () => {
  it("rolls to the next India date at 18:30Z", () => {
    expect(istDate("2026-11-03T18:29:59.999Z")).toBe("2026-11-03");
    expect(istDate("2026-11-03T18:30:00.000Z")).toBe("2026-11-04");
  });
  it("keeps the India date just after India midnight", () => {
    expect(istDate("2026-11-02T18:30:00.000Z")).toBe("2026-11-03");
    expect(istDate("2026-11-02T18:29:59.999Z")).toBe("2026-11-02");
  });
  it("handles year, month and leap-day ends", () => {
    expect(istDate("2026-12-31T18:30:00Z")).toBe("2027-01-01");
    expect(istDate("2027-02-28T20:00:00Z")).toBe("2027-03-01");
    expect(istDate("2028-02-28T18:30:00Z")).toBe("2028-02-29");
  });
  it("reads offsets in the input", () => {
    expect(istDate("2026-11-03T00:00:00+05:30")).toBe("2026-11-03");
    expect(istDate("2026-11-03T23:59:00+05:30")).toBe("2026-11-03");
  });
  it("rejects garbage", () => {
    expect(() => istDate("not a date")).toThrow(RangeError);
  });
});

describe("addDaysISO and daysBetween", () => {
  it("adds and subtracts across month and year ends", () => {
    expect(addDaysISO("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDaysISO("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDaysISO("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDaysISO("2026-11-03", 0)).toBe("2026-11-03");
  });
  it("counts whole days, negative when reversed", () => {
    expect(daysBetween("2026-11-03", "2026-11-03")).toBe(0);
    expect(daysBetween("2026-11-03", "2026-11-10")).toBe(7);
    expect(daysBetween("2026-11-10", "2026-11-03")).toBe(-7);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
  it("rejects malformed dates", () => {
    expect(() => daysBetween("2026-1-3", "2026-11-03")).toThrow(RangeError);
    expect(() => addDaysISO("2026-13-45", 1)).toThrow(RangeError);
  });
  it("isISODate rejects impossible dates", () => {
    expect(isISODate("2026-02-29")).toBe(false);
    expect(isISODate("2028-02-29")).toBe(true);
    expect(isISODate("2026-11-3")).toBe(false);
  });
});
