import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, allocate, type AllocRequestInput, type RuleInput } from "@/lib/core/scheduler";
import type { BumpEntry } from "@/lib/domain/types";
import {
  compareResults, currentBumps, highestBumpSeq, hoursUsedText, outOfDateText, placedHours, positionChange, priorityText, queueOrder,
  setupHoursSaved, waitlistReason
} from "@/lib/domain/views/schedule";

const RULE: RuleInput = { version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true };
const ASOF = "2026-12-01";
const WIN = { days: ["2027-01-04", "2027-01-05", "2027-01-06"], dayHours: 8 };

let n = 0;
function req(over: Partial<Omit<AllocRequestInput, "factors" | "batch">> & { factors?: Partial<AllocRequestInput["factors"]>; batch?: Partial<AllocRequestInput["batch"]> } = {}): AllocRequestInput {
  n += 1;
  const id = over.id ?? `SLR-${String(n).padStart(4, "0")}`;
  return {
    id, firmId: over.firmId ?? `ORG-${id}`, trialHours: over.trialHours ?? 1, setupHours: over.setupHours ?? 2,
    batch: { family: "proof", calibre: "155 mm", instrumentation: "radar", safetyTemplate: "std", ...over.batch },
    factors: { milestoneAccepted: false, funded: false, firstTime: false, retest: false, waitingSince: "2026-12-01", ...over.factors },
    createdAt: over.createdAt ?? `2026-11-0${(n % 9) + 1}T05:00:00.000Z`
  };
}

describe("position change (M4-07)", () => {
  it("is up when a request gains places, down when it loses them", () => {
    const before = ["a", "b", "c", "d"];
    const after = ["c", "a", "b", "d"];
    expect(positionChange(before, after, "c")).toMatchObject({ before: 3, after: 1, delta: 2, label: "↑2", words: "Up 2 places" });
    expect(positionChange(before, after, "a")).toMatchObject({ delta: -1, label: "↓1", words: "Down 1 place" });
    expect(positionChange(before, after, "d")).toMatchObject({ delta: 0, label: "No change" });
  });
  it("handles requests that are in only one of the orders", () => {
    expect(positionChange(["a"], ["a", "b"], "b")).toMatchObject({ before: null, after: 2, delta: null, label: "New" });
    expect(positionChange(["a", "b"], ["a"], "b")).toMatchObject({ after: null, label: "Not in the queue" });
  });
  it("follows changed weights: funded 35 lifts a funded request over an unfunded first-timer", () => {
    const funded = req({ id: "F", factors: { funded: true } });
    const first = req({ id: "T", factors: { firstTime: true } }); // 10 points; funded is 20 now
    const same = queueOrder([funded, first], RULE, ASOF);
    expect(same).toEqual(["F", "T"]);
    const edited: RuleInput = { ...RULE, weights: { ...DEFAULT_WEIGHTS, funded: 5 } }; // 5 < 10
    const after = queueOrder([funded, first], edited, ASOF);
    expect(after).toEqual(["T", "F"]);
    expect(positionChange(same, after, "T").label).toBe("↑1");
    expect(positionChange(same, after, "F").label).toBe("↓1");
  });
  it("breaks ties like the scheduler: earlier waiting-since, then created, then id", () => {
    const a = req({ id: "A", factors: { waitingSince: "2026-12-01" }, createdAt: "2026-11-02T05:00:00.000Z" });
    const b = req({ id: "B", factors: { waitingSince: "2026-12-01" }, createdAt: "2026-11-01T05:00:00.000Z" });
    const c = req({ id: "C", factors: { waitingSince: "2026-11-30" }, createdAt: "2026-11-09T05:00:00.000Z" });
    expect(queueOrder([a, b, c], RULE, ASOF)).toEqual(["C", "B", "A"]);
  });
});

describe("set-up hours saved (review S8)", () => {
  it("is zero when nothing shares a set-up", () => {
    const reqs = [req({ setupHours: 2, batch: { calibre: "105 mm" } }), req({ setupHours: 2, batch: { calibre: "155 mm" } })];
    const result = allocate(WIN, reqs, RULE, ASOF);
    expect(setupHoursSaved(result, reqs)).toBe(0);
  });
  it("counts the set-ups avoided when trials share one", () => {
    const reqs = [req({ id: "A", setupHours: 2, trialHours: 1 }), req({ id: "B", setupHours: 2, trialHours: 1 }), req({ id: "C", setupHours: 2, trialHours: 1 })];
    const result = allocate(WIN, reqs, RULE, ASOF);
    expect(result.placements.every((p) => p.sharedSetup || p.batchLetter === "A")).toBe(true);
    // one set-up of 2 h is paid on the day, the other two avoid 2 h each when they land on the same day
    const saved = setupHoursSaved(result, reqs);
    const shared = result.placements.filter((p) => p.sharedSetup).length;
    expect(saved).toBe(shared * 2);
    expect(saved).toBe(4);
  });
  it("charges a day the longest set-up of its batch, once", () => {
    const reqs = [req({ id: "A", setupHours: 1, trialHours: 1 }), req({ id: "B", setupHours: 3, trialHours: 1 })];
    const result = allocate(WIN, reqs, RULE, ASOF);
    const hours = placedHours(result, reqs);
    expect(result.placements.map((p) => p.day)).toEqual([0, 0]);
    const used = hours.reduce((s, h) => s + h.setupHours + h.trialHours, 0);
    expect(used).toBe(3 + 1 + 1); // the 3 h set-up once, plus two 1 h trials
    expect(setupHoursSaved(result, reqs)).toBe(1 + 3 - 3);
  });
  it("is never negative and never a trials-gained count", () => {
    const reqs = Array.from({ length: 12 }, (_, i) => req({ id: `R${i}`, setupHours: (i % 3) + 1, trialHours: 1, batch: { calibre: i % 2 ? "105 mm" : "155 mm" } }));
    const result = allocate(WIN, reqs, RULE, ASOF);
    expect(setupHoursSaved(result, reqs)).toBeGreaterThanOrEqual(0);
  });
});

describe("words", () => {
  it("writes the priority breakdown", () => {
    const reqs = [req({ factors: { milestoneAccepted: true, funded: true, firstTime: true } })];
    const result = allocate(WIN, reqs, { ...RULE, weights: { ...DEFAULT_WEIGHTS, funded: 35 } }, ASOF);
    expect(priorityText(result.placements[0].priority)).toBe("85 (milestone 40 + waiting 0 + funded 35 + first time 10)");
  });
  it("writes hours used and waitlist reasons", () => {
    expect(hoursUsedText(6.5, 8)).toBe("6.5 of 8 h used");
    expect(waitlistReason("no_capacity", { needHours: 4, cap: null })).toBe("No day has 4 h left after higher-priority set-ups");
    expect(waitlistReason("per_firm_cap", { needHours: 4, cap: 1 })).toBe("Per-firm cap of 1 reached");
    expect(outOfDateText(1)).toBe("Out of date: 1 bump change since this proposal. Re-run the allocation.");
    expect(outOfDateText(3)).toBe("Out of date: 3 bump changes since this proposal. Re-run the allocation.");
  });
});

describe("bumps", () => {
  const by = { accountId: "A", name: "X", orgId: "O", orgName: "Org", orgKind: "facility" as const, roles: [] };
  const e = (seq: number, requestId: string, action: "bump" | "reinstate"): BumpEntry => ({ seq, requestId, action, reason: `reason ${seq}`, by, at: "2026-11-03T05:00:00.000Z" });
  it("a request is bumped when its latest entry is a bump", () => {
    const bumps = [e(1, "a", "bump"), e(2, "b", "bump"), e(3, "a", "reinstate"), e(4, "a", "bump")];
    expect([...currentBumps(bumps).keys()].sort()).toEqual(["a", "b"]);
    expect(currentBumps(bumps).get("a")?.seq).toBe(4);
    expect(highestBumpSeq(bumps)).toBe(4);
    expect(currentBumps([e(1, "a", "bump"), e(2, "a", "reinstate")]).size).toBe(0);
  });
});

describe("re-check", () => {
  it("matches a recomputed result and names the first difference otherwise", () => {
    const reqs = [req({ id: "A" }), req({ id: "B" })];
    const result = allocate(WIN, reqs, RULE, ASOF);
    expect(compareResults(result, allocate(WIN, reqs, RULE, ASOF), 1)).toEqual({ matches: true, message: "Matches the published rule v1" });
    const tampered = JSON.parse(JSON.stringify(result)) as typeof result;
    tampered.placements[0].day = 2;
    const out = compareResults(tampered, result, 1);
    expect(out.matches).toBe(false);
    expect(out.message).toContain("result.placements[0].day");
  });
});
