import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatDue, formatSize, shortFingerprint, withInstance } from "@/lib/client/format";
import { truncate } from "@/lib/core/text";

describe("display formats", () => {
  it("formats dates and date-times in India time", () => {
    expect(formatDate("2026-11-03")).toBe("3 Nov 2026");
    expect(formatDate("2026-11-03T05:00:00.000Z")).toBe("3 Nov 2026");
    expect(formatDate("2026-11-02T19:00:00.000Z")).toBe("3 Nov 2026"); // 00:30 IST next day
    expect(formatDateTime("2026-11-03T04:45:00.000Z")).toBe("3 Nov 2026, 10:15 IST");
    expect(formatDateTime("2026-12-31T20:00:00.000Z")).toBe("1 Jan 2027, 01:30 IST");
  });

  it("formats due dates", () => {
    expect(formatDue("2026-11-11", "2026-11-04")).toBe("Due 11 Nov (in 7 days)");
    expect(formatDue("2026-11-05", "2026-11-04")).toBe("Due 5 Nov (in 1 day)");
    expect(formatDue("2026-11-04", "2026-11-04")).toBe("Due today");
    expect(formatDue("2026-11-02", "2026-11-04")).toBe("Overdue by 2 days");
    expect(formatDue("2026-11-03", "2026-11-04")).toBe("Overdue by 1 day");
  });

  it("formats sizes", () => {
    expect(formatSize(12)).toBe("12 B");
    expect(formatSize(340 * 1024)).toBe("340 KB");
    expect(formatSize(1.2 * 1024 * 1024)).toBe("1.2 MB");
    expect(formatSize(25 * 1024 * 1024)).toBe("25 MB");
  });

  it("shortens fingerprints and ids", () => {
    expect(shortFingerprint("ab".repeat(32))).toBe("abababababab…");
    expect(withInstance("REC-0001", "3f9a2c1b-aaaa-bbbb-cccc-000000000000")).toBe("REC-0001 · 3f9a2c1b");
  });

  it("truncates long labels with an ellipsis", () => {
    expect(truncate("short")).toBe("short");
    const t = truncate("A".repeat(40), 32);
    expect(t).toHaveLength(32);
    expect(t.endsWith("…")).toBe(true);
  });
});
