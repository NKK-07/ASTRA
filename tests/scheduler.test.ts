import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, allocate, batchKeyOf, priorityOf, validateRule, type AllocRequestInput, type RuleInput } from "@/lib/core/scheduler";

const RULE: RuleInput = { version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true };
const ASOF = "2026-12-01";

let n = 0;
function req(over: Partial<Omit<AllocRequestInput, "factors" | "batch">> & {
  factors?: Partial<AllocRequestInput["factors"]>; batch?: Partial<AllocRequestInput["batch"]>;
} = {}): AllocRequestInput {
  n += 1;
  const id = over.id ?? `SLR-${String(n).padStart(4, "0")}`;
  return {
    id,
    firmId: over.firmId ?? `ORG-${id}`,
    trialHours: over.trialHours ?? 1,
    setupHours: over.setupHours ?? 2,
    batch: { family: "proof", calibre: "155 mm", instrumentation: "radar", safetyTemplate: "std", ...over.batch },
    factors: { milestoneAccepted: false, funded: false, firstTime: false, retest: false, waitingSince: "2026-12-01", ...over.factors },
    createdAt: over.createdAt ?? `2026-11-0${(n % 9) + 1}T05:00:00.000Z`
  };
}
const window1 = (dayHours = 8, days = 1) => ({ days: Array.from({ length: days }, (_, i) => `2027-01-0${i + 1}`), dayHours });
const ids = (r: ReturnType<typeof allocate>) => r.placements.map((p) => p.requestId);

describe("priorityOf", () => {
  it("scores with the default weights", () => {
    const r = req({ factors: { milestoneAccepted: true, funded: true, firstTime: true, waitingSince: "2026-10-01" } });
    const p = priorityOf(r, RULE, ASOF); // 61 days waiting -> 20 points
    expect(p).toEqual({ total: 40 + 20 + 20 + 10, milestone: 40, waiting: 20, funded: 20, firstTime: 10, retest: 0, waitingDays: 61 });
  });
  it("caps waiting points and never goes negative", () => {
    expect(priorityOf(req({ factors: { waitingSince: "2025-01-01" } }), RULE, ASOF).waiting).toBe(30);
    const future = priorityOf(req({ factors: { waitingSince: "2026-12-15" } }), RULE, ASOF);
    expect(future.waitingDays).toBe(0);
    expect(future.waiting).toBe(0);
  });
  it("follows changed weights (funded 35)", () => {
    const rule: RuleInput = { ...RULE, weights: { ...DEFAULT_WEIGHTS, funded: 35 } };
    expect(priorityOf(req({ factors: { funded: true } }), rule, ASOF).total).toBe(35);
    expect(priorityOf(req({ factors: { funded: true } }), RULE, ASOF).total).toBe(20);
  });
  it("uses days per point and retest weight", () => {
    const rule: RuleInput = { ...RULE, weights: { ...DEFAULT_WEIGHTS, waitingDaysPerPoint: 10, retest: 7 } };
    const p = priorityOf(req({ factors: { waitingSince: "2026-11-01", retest: true } }), rule, ASOF); // 30 days
    expect(p.waiting).toBe(3);
    expect(p.retest).toBe(7);
    expect(p.total).toBe(10);
  });
});

describe("validateRule", () => {
  it("accepts the defaults and a cap", () => {
    expect(validateRule(RULE)).toEqual([]);
    expect(validateRule({ ...RULE, perFirmCap: 2 })).toEqual([]);
  });
  it("rejects out-of-range and non-integer values", () => {
    expect(validateRule({ ...RULE, weights: { ...DEFAULT_WEIGHTS, funded: 101 } })).toHaveLength(1);
    expect(validateRule({ ...RULE, weights: { ...DEFAULT_WEIGHTS, milestone: -1 } })).toHaveLength(1);
    expect(validateRule({ ...RULE, weights: { ...DEFAULT_WEIGHTS, firstTime: 2.5 } })).toHaveLength(1);
    expect(validateRule({ ...RULE, weights: { ...DEFAULT_WEIGHTS, waitingDaysPerPoint: 0 } })).toHaveLength(1);
    expect(validateRule({ ...RULE, weights: { ...DEFAULT_WEIGHTS, waitingDaysPerPoint: 31 } })).toHaveLength(1);
    expect(validateRule({ ...RULE, perFirmCap: 0 })).toHaveLength(1);
    expect(validateRule({ ...RULE, perFirmCap: 51 })).toHaveLength(1);
  });
});

describe("batchKeyOf", () => {
  it("lists the four fields (unambiguously), or is solo when batching is off", () => {
    const r = req({ id: "SLR-9000" });
    expect(batchKeyOf(r, RULE)).toBe(JSON.stringify(["proof", "155 mm", "radar", "std"]));
    expect(batchKeyOf(r, { ...RULE, batching: false })).toBe("solo:SLR-9000");
  });
});

describe("allocate", () => {
  it("is deterministic under input reordering", () => {
    const reqs = [
      req({ id: "A", factors: { funded: true } }), req({ id: "B", factors: { milestoneAccepted: true } }),
      req({ id: "C", batch: { calibre: "105 mm" } }), req({ id: "D", factors: { firstTime: true }, batch: { calibre: "105 mm" } }),
      req({ id: "E", trialHours: 3 }), req({ id: "F", setupHours: 4, batch: { family: "rocket" } })
    ];
    const w = window1(8, 2);
    const a = allocate(w, reqs, RULE, ASOF);
    const b = allocate(w, [...reqs].reverse(), RULE, ASOF);
    const c = allocate(w, [reqs[3], reqs[0], reqs[5], reqs[1], reqs[4], reqs[2]], RULE, ASOF);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it("breaks ties by waitingSince, createdAt, then id", () => {
    const base = { factors: {} };
    const a = req({ id: "Z", createdAt: "2026-11-01T00:00:00.000Z", ...base });
    const b = req({ id: "A", createdAt: "2026-11-02T00:00:00.000Z", ...base });
    const c = req({ id: "M", createdAt: "2026-11-02T00:00:00.000Z", ...base });
    // all different firms and batch keys so none shares; one big day fits all
    for (const r of [a, b, c]) r.batch.family = r.id;
    const r = allocate(window1(24), [c, b, a], RULE, ASOF);
    expect(ids(r)).toEqual(["Z", "A", "M"]);
  });

  it("never exceeds the day's minutes, charging the maximum set-up per batch once", () => {
    // one batch, set-ups 2 h and 3 h, 1 h trials, one 8 h day
    const reqs = [req({ id: "A", setupHours: 2, factors: { funded: true } }), req({ id: "B", setupHours: 3 }), req({ id: "C", setupHours: 2 })];
    const r = allocate(window1(8), reqs, RULE, ASOF);
    // A opens 2h+1h = 3h; B shares and raises set-up to 3h: +1h set-up +1h trial = 5h; C shares: +1h = 6h
    expect(r.placements).toHaveLength(3);
    const used = 3 + 2 + 1;
    expect(used).toBeLessThanOrEqual(8);
    // a fourth trial of 2.5 h would need 8.5 h in total, so it must not fit; 2 h fits exactly: 6 + 2 = 8
    const fits = allocate(window1(8), [...reqs, req({ id: "D", trialHours: 2 })], RULE, ASOF);
    expect(fits.placements).toHaveLength(4);
    const over = allocate(window1(8), [...reqs, req({ id: "D", trialHours: 2.5 })], RULE, ASOF);
    expect(over.placements).toHaveLength(3);
    expect(over.waitlist.map((w) => w.requestId)).toEqual(["D"]);
    expect(over.waitlist[0].reason).toBe("no_capacity");
  });

  it("charges a later, longer set-up in a batch only for the difference", () => {
    // A (higher priority) 2 h set-up + 1 h trial; B 3 h set-up + 1 h trial: total 3 + 2 = 5 h, so 6 h day fits both with room for 1 h
    const reqs = [req({ id: "A", setupHours: 2, factors: { funded: true } }), req({ id: "B", setupHours: 3 })];
    const r = allocate(window1(5), reqs, RULE, ASOF);
    expect(r.placements).toHaveLength(2);
    expect(r.placements.find((p) => p.requestId === "B")?.sharedSetup).toBe(true);
    const tight = allocate(window1(4.9), reqs, RULE, ASOF);
    expect(tight.placements).toHaveLength(1);
  });

  // Review S8: batching does NOT always fit at least as many trials as no batching (priority order inside a batch can
  // crowd out smaller trials, about 1.7% of random cases), so no test or screen may claim a trial-count gain. What always
  // holds is that a day's minutes are never exceeded and a batch's set-up is charged once per day; this case shows both.
  it("shares one set-up per batch per day (six 1 h trials and one 2 h set-up fill an 8 h day), and gives each its own set-up when off", () => {
    const reqs = Array.from({ length: 6 }, (_, i) => req({ id: `R${i}`, trialHours: 1, setupHours: 2 }));
    const on = allocate(window1(8), reqs, RULE, ASOF);
    const off = allocate(window1(8), reqs, { ...RULE, batching: false }, ASOF);
    // on: 2 h set-up once + 6 x 1 h = 8 h -> all six; off: 3 h each -> two per 8 h day
    expect(on.withBatching).toBe(6);
    expect(on.withoutBatching).toBe(2);
    expect(off.withBatching).toBe(2);
    expect(off.withoutBatching).toBe(2);
    expect(off.placements.every((p) => !p.sharedSetup)).toBe(true);
    expect(off.placements.every((p) => p.batchKey.startsWith("solo:"))).toBe(true);
    expect(off.placements.every((p) => p.batchLetter === undefined)).toBe(true);
  });

  it("does not share across different batch keys", () => {
    const reqs = [req({ id: "A" }), req({ id: "B", batch: { calibre: "105 mm" } })];
    const r = allocate(window1(24), reqs, RULE, ASOF);
    expect(r.placements.every((p) => !p.sharedSetup)).toBe(true);
    expect(r.placements.every((p) => p.batchLetter === undefined)).toBe(true);
  });

  it("labels batches with more than one placed trial A, B, ...", () => {
    const reqs = [
      req({ id: "A1", factors: { funded: true } }), req({ id: "A2" }),
      req({ id: "B1", batch: { calibre: "105 mm" } }), req({ id: "B2", batch: { calibre: "105 mm" } }),
      req({ id: "S1", batch: { calibre: "30 mm" } })
    ];
    const r = allocate(window1(24), reqs, RULE, ASOF);
    const letter = (id: string) => r.placements.find((p) => p.requestId === id)?.batchLetter;
    expect(letter("A1")).toBe("A");
    expect(letter("A2")).toBe("A");
    expect(letter("B1")).toBe("B");
    expect(letter("B2")).toBe("B");
    expect(letter("S1")).toBeUndefined();
  });

  it("per-firm cap 1 counts placements, not requests", () => {
    // Firm F's top request needs 9 h (does not fit an 8 h day); its second fits and must still be placed.
    const reqs = [
      req({ id: "F-top", firmId: "F", trialHours: 7, setupHours: 2, factors: { milestoneAccepted: true }, batch: { family: "x" } }),
      req({ id: "F-second", firmId: "F", trialHours: 1, setupHours: 1, batch: { family: "y" } }),
      req({ id: "F-third", firmId: "F", trialHours: 1, setupHours: 1, batch: { family: "y" } }),
      req({ id: "G", firmId: "G", trialHours: 1, setupHours: 1, batch: { family: "z" } })
    ];
    const r = allocate(window1(8), reqs, { ...RULE, perFirmCap: 1 }, ASOF);
    expect(ids(r).sort()).toEqual(["F-second", "G"]);
    expect(r.waitlist.find((w) => w.requestId === "F-top")?.reason).toBe("no_capacity");
    expect(r.waitlist.find((w) => w.requestId === "F-third")?.reason).toBe("per_firm_cap");
  });

  it("applies the cap when batching is off too, and reports withoutBatching with the same cap", () => {
    const reqs = [req({ id: "A", firmId: "F" }), req({ id: "B", firmId: "F" }), req({ id: "C", firmId: "G" })];
    const r = allocate(window1(24), reqs, { ...RULE, perFirmCap: 1, batching: false }, ASOF);
    expect(ids(r).sort()).toEqual(["A", "C"]);
    expect(r.withoutBatching).toBe(2);
  });

  it("leaves excluded requests out of both lists", () => {
    const reqs = [req({ id: "A" }), req({ id: "B" }), req({ id: "C", trialHours: 20 })];
    const r = allocate(window1(8), reqs, RULE, ASOF, ["B", "C"]);
    expect(ids(r)).toEqual(["A"]);
    expect(r.waitlist).toEqual([]);
  });

  it("fills an 8 h day exactly with sixteen 0.25 h trials and one 4 h set-up", () => {
    const reqs = Array.from({ length: 16 }, (_, i) => req({ id: `T${String(i).padStart(2, "0")}`, trialHours: 0.25, setupHours: 4 }));
    const full = allocate(window1(8), reqs, RULE, ASOF);
    expect(full.placements).toHaveLength(16);
    expect(full.waitlist).toHaveLength(0);
    const seventeen = allocate(window1(8), [...reqs, req({ id: "T99", trialHours: 0.25, setupHours: 4 })], RULE, ASOF);
    expect(seventeen.placements).toHaveLength(16);
    expect(seventeen.waitlist).toHaveLength(1);
    expect(seventeen.waitlist[0].reason).toBe("no_capacity");
  });

  it("uses the day with the most time left for a new set-up", () => {
    const reqs = [
      req({ id: "A", trialHours: 4, setupHours: 1, factors: { funded: true }, batch: { family: "a" } }), // day 0 has 3 h left
      req({ id: "B", trialHours: 1, setupHours: 1, batch: { family: "b" } })
    ];
    const r = allocate(window1(8, 2), reqs, RULE, ASOF);
    expect(r.placements.find((p) => p.requestId === "A")?.day).toBe(0);
    expect(r.placements.find((p) => p.requestId === "B")?.day).toBe(1);
  });

  it("does not mutate its inputs and returns no prose", () => {
    const reqs = [req({ id: "A" }), req({ id: "B" })];
    const before = JSON.stringify(reqs);
    const r = allocate(window1(8), reqs, RULE, ASOF);
    expect(JSON.stringify(reqs)).toBe(before);
    expect(r.ruleVersion).toBe(1);
    expect(r.asOf).toBe(ASOF);
    expect(typeof r.placements[0].priority.total).toBe("number");
  });
});
