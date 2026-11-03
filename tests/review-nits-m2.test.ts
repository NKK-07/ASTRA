// Review NITs 5 and 6 of docs/review-m1.md, closed in the M2 close-out.
import { describe, expect, it } from "vitest";
import { allocate, batchKeyOf, DEFAULT_WEIGHTS, type AllocRequestInput, type RuleInput } from "@/lib/core/scheduler";
import { parseAllocateInput } from "@/lib/server/validate";

const RULE: RuleInput = { version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true };
const req = (id: string, batch: AllocRequestInput["batch"], over: Partial<AllocRequestInput> = {}): AllocRequestInput => ({
  id, firmId: `F-${id}`, trialHours: 1, setupHours: 1, batch,
  factors: { milestoneAccepted: false, funded: false, firstTime: false, retest: false, waitingSince: "2026-12-01" },
  createdAt: "2026-11-01T05:00:00.000Z", ...over
});
const batch = (family: string, calibre: string) => ({ family, calibre, instrumentation: "radar", safetyTemplate: "std" });

describe("NIT 5: the batch key cannot collide", () => {
  it("fields that contain the old separator no longer look like other fields", () => {
    const a = req("A", batch("a|b", "c"));
    const b = req("B", batch("a", "b|c"));
    expect(batchKeyOf(a, RULE)).not.toBe(batchKeyOf(b, RULE));
    // so two such requests are not charged one shared set-up
    const r = allocate({ days: ["2027-01-01"], dayHours: 8 }, [a, b], RULE, "2026-12-10");
    expect(r.placements.every((p) => !p.sharedSetup)).toBe(true);
  });

  it("equal fields still share a key", () => {
    expect(batchKeyOf(req("A", batch("proof", "155 mm")), RULE)).toBe(batchKeyOf(req("B", batch("proof", "155 mm")), RULE));
  });
});

describe("NIT 6: the allocate input parser", () => {
  const ok = () => ({
    window: { days: ["2027-01-01", "2027-01-02"], dayHours: 8 },
    requests: [req("R1", batch("a", "b")), req("R2", batch("a", "b"))],
    rule: { version: 1, perFirmCap: null, batching: true, weights: DEFAULT_WEIGHTS },
    asOf: "2026-12-10"
  });

  it("accepts a good input", () => {
    expect(parseAllocateInput(ok())).not.toBeNull();
  });

  it("refuses the same day twice and the same request id twice", () => {
    expect(parseAllocateInput({ ...ok(), window: { days: ["2027-01-01", "2027-01-01"], dayHours: 8 } })).toBeNull();
    expect(parseAllocateInput({ ...ok(), requests: [req("R1", batch("a", "b")), req("R1", batch("a", "b"))] })).toBeNull();
  });

  it("writes every createdAt in one format, so the tie-break compares times and not spellings", () => {
    const input = { ...ok(), requests: [req("R1", batch("a", "b"), { createdAt: "2026-11-01T05:00:00Z" }), req("R2", batch("a", "b"), { createdAt: "2026-11-01T05:00:00.000Z" })] };
    const parsed = parseAllocateInput(input)!;
    expect(parsed.requests.map((r) => r.createdAt)).toEqual(["2026-11-01T05:00:00.000Z", "2026-11-01T05:00:00.000Z"]);
  });
});
