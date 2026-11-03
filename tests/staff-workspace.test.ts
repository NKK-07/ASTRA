// M3-09/M3-10: what the facility's workspace shows for one application (lib/domain/views/staffApplication.ts).
// People, firms and facilities come from the real commands; the application and requests are injected into a copy of the
// database (tests/policyFixtures.ts) so this test does not wait for the application commands.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import type { Application, Db } from "@/lib/domain/types";
import { staffApplicationView, REJECTION_LABELS } from "@/lib/domain/views/staffApplication";
import { copyDb, injectApplication, injectRequest, line, NOW, policyWorld } from "./policyFixtures";

afterEach(() => __resetLoaderForTests());

const TRIAL_PLAN = line("F-1", "apply", [], "Trial plan");
const SAFETY_CASE = line("F-4", "apply", ["safety_officer"], "Safety case");
const DRAWING = line("F-3", "after_approval", [], "Drawing");

async function setup(status: Application["status"] = "submitted") {
  const w = await policyWorld();
  const db = copyDb(w.db());
  const { app, files } = injectApplication(db, { firmId: w.firmA.firmId, facilityId: w.facA.facilityId, accountId: w.firmA.accountId, status, lines: [TRIAL_PLAN, SAFETY_CASE, DRAWING] });
  app.firmSnapshot = {
    name: "Alpha Defence Pvt Ltd", firmType: "msme", address: { line1: "1 Test Road", city: "Pune", state: "Maharashtra", pin: "411001" },
    pan: "AAAAA0000A", signatory: { name: "A Signer", designation: "Director" }, verifiedNote: "Checked by a person.", recognitions: []
  };
  app.productSnapshot = { name: "Seeker", category: "Munition", description: "", specs: "" };
  app.schemeSnapshot = null;
  app.testSnapshot = [{ id: "TST-0001", name: "Vibration", family: "environmental", standards: [] }];
  app.openedStages = ["apply"];
  return { ...w, db, app, files };
}

describe("staffApplicationView", () => {
  it("answers only for staff of the facility the application was sent to, and never for a draft", async () => {
    const { db, app, as } = await setup("submitted");
    expect(staffApplicationView(db, as.ownerA, app.id, NOW)).not.toBeNull();
    for (const v of [as.ownerB, as.firmA, as.firmB, as.admin, null]) expect(staffApplicationView(db, v, app.id, NOW)).toBeNull();
    const draft = await setup("draft");
    expect(staffApplicationView(draft.db, draft.as.ownerA, draft.app.id, NOW)).toBeNull();
    expect(staffApplicationView(db, as.ownerA, "APP-9999", NOW)).toBeNull();
  });

  it("groups the bound lines by stage, hides files on restricted lines and tells which stages are not open", async () => {
    const { db, app, as } = await setup("submitted");
    const owner = staffApplicationView(db, as.ownerA, app.id, NOW)!;
    const apply = owner.stages.find((s) => s.stage === "apply")!;
    expect(apply.opened).toBe(true);
    expect(apply.lines.map((l) => l.name)).toEqual(["Trial plan", "Safety case"]);
    expect(apply.lines.every((l) => l.lockedReason === null && l.files.length === 1)).toBe(true); // the owner opens everything at tier 1

    const operator = staffApplicationView(db, as.operatorA, app.id, NOW)!;
    const safety = operator.stages.find((s) => s.stage === "apply")!.lines.find((l) => l.name === "Safety case")!;
    expect(safety.lockedReason).toBe("Restricted to: Safety officer");
    expect(safety.files).toEqual([]);
    expect(operator.stages.find((s) => s.stage === "apply")!.lines.find((l) => l.name === "Trial plan")!.files).toHaveLength(1);

    const later = owner.stages.find((s) => s.stage === "after_approval")!;
    expect(later.opened).toBe(false);
    expect(later.opensNote).toMatch(/Opens when Proof Range A approves/);
    expect(operator.stages.find((s) => s.stage === "apply")!.lines[0].requirement).toBe("required");
  });

  it("counts replies to check and skip requests to decide; open requests come before closed ones", async () => {
    const { db, app, as } = await setup("submitted");
    const { req } = injectRequest(db, app, { raisedBy: as.safetyA.accountId });
    app.responses[TRIAL_PLAN.mergedKey].waiver = { reason: "Not available yet", requestedAt: NOW };
    let v = staffApplicationView(db, as.operatorA, app.id, NOW)!;
    expect(v.attention).toEqual({ repliesToCheck: 1, skipRequestsToDecide: 1 });
    expect(v.requests.open.map((r) => r.id)).toEqual([req.id]);
    expect(v.stages[0].lines[0].status).toBe("waiver_pending");
    expect(v.stages[0].lines[0].canDecideSkip).toBe(true);

    req.status = "waived";
    app.responses[TRIAL_PLAN.mergedKey].waiver!.decision = { accepted: true, note: "ok", by: app.createdBy, at: NOW };
    v = staffApplicationView(db, as.operatorA, app.id, NOW)!;
    expect(v.attention).toEqual({ repliesToCheck: 0, skipRequestsToDecide: 0 });
    expect(v.requests.closed.map((r) => r.id)).toEqual([req.id]);
    expect(v.stages[0].lines[0].status).toBe("waived");
    expect(v.stages[0].lines[0].canDecideSkip).toBe(false);
  });

  it("the decision panel: owner and operator may act; a safety officer may not; a member of the firm is told why", async () => {
    const { db, app, as, firmA } = await setup("submitted");
    expect(staffApplicationView(db, as.ownerA, app.id, NOW)!.decision).toMatchObject({ canAct: true, disabledReason: null, openableStages: ["after_approval", "before_trial", "after_trial"] });
    expect(staffApplicationView(db, as.safetyA, app.id, NOW)!.decision).toMatchObject({ canAct: false, openableStages: [] });
    expect(staffApplicationView(db, as.safetyA, app.id, NOW)!.decision.disabledReason).toMatch(/Only the facility owner and operators/);

    // the owner of the facility is also a member of the applicant firm
    const both = copyDb(db);
    both.memberships.push({ id: "MBR-9999", accountId: as.ownerA.accountId, orgId: firmA.firmId, grants: [] } as unknown as Db["memberships"][number]);
    const v = staffApplicationView(both, as.ownerA, app.id, NOW)!;
    expect(v.decision.canAct).toBe(false);
    expect(v.decision.disabledReason).toBe("You are also a member of Alpha Defence Pvt Ltd, so another person must decide.");
    expect(v.decision.openableStages).toEqual([]);
  });

  it("counts required requests that are still open and shows a decision once made", async () => {
    const { db, app, as } = await setup("under_review");
    injectRequest(db, app, { raisedBy: as.safetyA.accountId }).req.status = "open";
    const open = staffApplicationView(db, as.ownerA, app.id, NOW)!;
    expect(open.decision.openRequiredCount).toBe(1);
    expect(open.awaitingFirm).toBe(true);

    app.status = "rejected";
    app.decision = { kind: "rejected", category: "safety", note: "Cannot test this item here.", by: app.createdBy, at: NOW };
    const done = staffApplicationView(db, as.ownerA, app.id, NOW)!;
    expect(done.decision.decided).toMatchObject({ kind: "rejected", categoryLabel: REJECTION_LABELS.safety, note: "Cannot test this item here." });
    expect(done.decision.canAct).toBe(false);
    expect(done.decision.disabledReason).toBeNull();
    expect(done.awaitingFirm).toBe(false);
  });

  it("offers the roles a reply can be limited to, without the facility owner", async () => {
    const { db, app, as } = await setup("submitted");
    const roles = staffApplicationView(db, as.operatorA, app.id, NOW)!.requestRoles.map((r) => r.role);
    expect(roles).toContain("safety_officer");
    expect(roles).not.toContain("facility_owner");
    expect(staffApplicationView(db, as.operatorA, app.id, NOW)!.viewer).toEqual({ name: "Operator One", roleLabels: ["Operator"] });
  });
});

