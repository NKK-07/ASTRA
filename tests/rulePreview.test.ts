import { describe, expect, it } from "vitest";
import { DEFAULT_WEIGHTS, allocate, type AllocRequestInput, type RuleInput } from "@/lib/core/scheduler";
import type { ActorRef } from "@/lib/domain/stamp";
import type { AllocationProposal, Db } from "@/lib/domain/types";
import { queueView } from "@/lib/domain/views/queue";
import { previewRows } from "@/lib/domain/views/rulePreview";
import { scheduleView } from "@/lib/domain/views/schedule";

const CURRENT: RuleInput = { version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true };
const ASOF = "2026-12-01";
const WIN = { days: ["2027-01-04", "2027-01-05"], dayHours: 8 };

function req(id: string, firmId: string, createdAt: string, factors: Partial<AllocRequestInput["factors"]> = {}): AllocRequestInput {
  return {
    id, firmId, trialHours: 2, setupHours: 1,
    batch: { family: "proof", calibre: "155 mm", instrumentation: "radar", safetyTemplate: "std" },
    factors: { milestoneAccepted: false, funded: false, firstTime: false, retest: false, waitingSince: ASOF, ...factors },
    createdAt
  };
}

describe("previewRows (M4-07)", () => {
  const funded = req("F", "firm-f", "2026-11-01T05:00:00.000Z", { funded: true });
  const first = req("T", "firm-t", "2026-11-02T05:00:00.000Z", { firstTime: true });
  const plain = req("P", "firm-p", "2026-11-03T05:00:00.000Z");

  it("reports position change as text when the weights move a request", () => {
    const edited: RuleInput = { ...CURRENT, version: 2, weights: { ...DEFAULT_WEIGHTS, funded: 5 } };
    const rows = previewRows(WIN, [funded, first, plain], [], ASOF, CURRENT, edited);
    expect(rows.map((r) => r.requestId)).toEqual(["T", "F", "P"]);
    const byId = Object.fromEntries(rows.map((r) => [r.requestId, r]));
    expect(byId.T.change).toMatchObject({ label: "↑1", words: "Up 1 place" });
    expect(byId.F.change).toMatchObject({ label: "↓1", words: "Down 1 place" });
    expect(byId.P.change.label).toBe("No change");
    expect([byId.F.pointsNow, byId.F.pointsEdited]).toEqual([20, 5]);
    expect(byId.T.position).toBe(1);
  });

  it("changes nothing when the rule is the same", () => {
    const rows = previewRows(WIN, [funded, first, plain], [], ASOF, CURRENT, CURRENT);
    expect(rows.every((r) => r.change.label === "No change" && r.placeNow === r.placeEdited)).toBe(true);
  });

  it("leaves bumped requests out, as the allocation does", () => {
    const rows = previewRows(WIN, [funded, first, plain], ["F"], ASOF, CURRENT, CURRENT);
    expect(rows.map((r) => r.requestId)).toEqual(["T", "P"]);
  });

  it("shows the waitlist under a per-firm cap and the places each rule gives", () => {
    const a1 = req("A1", "firm-a", "2026-11-01T05:00:00.000Z", { funded: true });
    const a2 = req("A2", "firm-a", "2026-11-02T05:00:00.000Z");
    const capped: RuleInput = { ...CURRENT, version: 2, perFirmCap: 1 };
    const rows = previewRows(WIN, [a1, a2], [], ASOF, CURRENT, capped);
    const a2row = rows.find((r) => r.requestId === "A2")!;
    expect(a2row.placeNow).toBe("Day 1");
    expect(a2row.placeEdited).toBe("Waitlist 1");
  });
});

describe("one pseudonym per firm in a window (4.4)", () => {
  // Three firms; firm C asked first, then B, then A (the viewer). Pseudonyms follow the first request.
  const reqs = [
    req("SLR-A", "firm-a", "2026-11-03T05:00:00.000Z"),
    req("SLR-B", "firm-b", "2026-11-02T05:00:00.000Z"),
    req("SLR-C", "firm-c", "2026-11-01T05:00:00.000Z")
  ];
  const win = { id: "WIN-0001", facilityId: "fac", quarter: "Q4 FY2026-27", days: WIN.days, dayHours: 8, closesOn: ASOF, status: "published" as const };
  const proposal = {
    no: 1, ruleVersion: 1, asOf: ASOF, inputs: reqs, excluded: [], bumpSeqAtRun: 0,
    result: allocate(WIN, reqs, CURRENT, ASOF), by: { name: "RA", orgName: "Range" }, at: "2026-12-02T05:00:00.000Z"
  } as unknown as AllocationProposal;
  const db = {
    orgs: [{ id: "fac", kind: "facility", name: "Range" }, { id: "firm-a", kind: "firm", name: "Alpha" }, { id: "firm-b", kind: "firm", name: "Beta" }, { id: "firm-c", kind: "firm", name: "Gamma" }],
    memberships: [{ id: "m", accountId: "acc-a", orgId: "firm-a", grants: [{ role: "firm_admin", status: "active" }] }],
    applications: [{ id: "APP-1", firmId: "firm-a", facilityId: "fac", status: "approved" }],
    windows: [{ ...win, proposals: [proposal], bumps: [], publishedProposalNo: 1 }],
    slotRequests: reqs.map((r) => ({ id: r.id, windowId: "WIN-0001", facilityId: "fac", firmId: r.firmId, testId: "T1", productId: "P1", applicationId: "APP-1", calibre: "155 mm", createdAt: r.createdAt })),
    facilityTests: [{ id: "T1", name: "Proof firing" }],
    products: [{ id: "P1", name: "Shell" }],
    priorityRules: [{ facilityId: "fac", version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true }],
    records: []
  } as unknown as Db;
  const viewer: ActorRef = { accountId: "acc-a", orgId: "firm-a" };

  it("gives the same Firm n on the schedule and in the queue", () => {
    // Same points for all three, so both views order them by first request: Gamma (Firm 1), Beta (Firm 2), Alpha (You).
    const sched = scheduleView(db, viewer, "WIN-0001", "2026-12-10")!;
    const fromSchedule = sched.current!.days.flatMap((d) => d.rows).map((r) => r.item.split(" · ")[0]);
    const fromQueue = queueView(db, viewer, "WIN-0001")!.rows.map((r) => r.who);
    expect(fromSchedule).toEqual(["Firm 1", "Firm 2", "You"]);
    expect(fromQueue).toEqual(fromSchedule);
  });
});
