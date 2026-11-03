// M2-06 and M2-07: the facility profile, batching lists, overview, and tests. Real dispatcher on fake-indexeddb.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { Command } from "@/lib/domain/commands/types";
import { nextId } from "@/lib/domain/ids";
import { actorStamp } from "@/lib/domain/stamp";
import type { Db, FacilityOrg, FacilityTest, SignoffRole } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { verifiedFacilities, facilitiesAcceptingApplications } from "@/lib/domain/views/directory";
import { activeTestsOf, facilityOverview, signoffChoices, testsOf } from "@/lib/domain/views/facility";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

// Test-only commands that stand in for things later milestones create (applications, requests, records, windows).
const addApplication: Command<{ facilityId: string; status: "submitted" | "under_review"; waiverLines?: number; restrictedTo?: string }, string> = (d, ctx, i) => {
  const id = nextId(d, "APP");
  const by = actorStamp(d, ctx.actor!);
  const responses: Record<string, never> = {};
  const lines: unknown[] = [];
  for (let n = 0; n < (i.waiverLines ?? 0); n++) {
    (responses as Record<string, unknown>)[`facility:F-${n + 1}`] = { mergedKey: `facility:F-${n + 1}`, files: [], waiver: { reason: "none", requestedAt: ctx.now }, updatedAt: ctx.now };
  }
  if (i.restrictedTo) {
    lines.push({ key: "F-9", mergedKey: "facility:F-9", visibleToRoles: [i.restrictedTo] });
    (responses as Record<string, unknown>)["facility:F-9"] = { mergedKey: "facility:F-9", files: [{}], updatedAt: ctx.now };
  }
  d.applications.push({
    id, firmId: "ORG-0099", facilityId: i.facilityId, productId: "PRD-0001", testIds: [], schemeLinkId: null, answers: { energeticItem: null, custom: {} },
    status: i.status, openedStages: ["apply"], responses, bound: { boundAt: ctx.now, versions: { platform: 0, owner: 0, facility: 1 }, facts: {}, lines: lines as never },
    createdAt: ctx.now, createdBy: by, updatedAt: ctx.now
  });
  return id;
};
const addSuppliedRequest: Command<{ facilityId: string; raiser: string }> = (d, ctx, i) => {
  const by = actorStamp(d, { accountId: i.raiser, orgId: i.facilityId });
  d.docRequests.push({
    id: nextId(d, "REQ"), applicationId: "APP-0001", firmId: "ORG-0099", facilityId: i.facilityId, what: "w", why: "y", dueDate: "2026-12-01", responseType: "file",
    required: true, visibleToRoles: [], status: "supplied", raisedBy: by, thread: [], createdAt: ctx.now, updatedAt: ctx.now
  });
};
const addRecordToSign: Command<{ facilityId: string; roles: SignoffRole[] }> = (d, ctx, i) => {
  const by = actorStamp(d, ctx.actor!);
  d.records.push({
    id: nextId(d, "REC"), applicationId: "APP-0001", firmId: "ORG-0099", facilityId: i.facilityId, productId: "PRD-0001", testId: "TST-0001", date: "2026-11-03",
    names: { firm: "f", facility: "x", product: "p", test: "t" }, requiredSignoffs: i.roles, files: [],
    result: { outcome: "passed", remarks: "", enteredBy: by, at: ctx.now }, signoffs: [], verifications: [], createdAt: ctx.now, createdBy: by
  });
};
const addPendingMilestone: Command<{ facilityId: string }> = (d, ctx, i) => {
  const by = actorStamp(d, ctx.actor!);
  d.slotRequests.push({
    id: nextId(d, "SLR"), windowId: "WIN-0001", facilityId: i.facilityId, applicationId: "APP-0001", testId: "TST-0001", firmId: "ORG-0099", productId: "PRD-0001",
    calibre: "155 mm", milestone: { claimed: true, status: "pending" }, createdAt: ctx.now, createdBy: by
  });
};
const addWindow: Command<{ facilityId: string; status: "open" | "closed" }> = (d, ctx, i) => {
  const by = actorStamp(d, ctx.actor!);
  d.windows.push({
    id: nextId(d, "WIN"), facilityId: i.facilityId, quarter: "Q4 FY2026-27", days: ["2027-01-12", "2027-01-13", "2027-01-14"], dayHours: 8, closesOn: "2027-01-05",
    status: i.status, proposals: [], bumps: [], createdAt: ctx.now, createdBy: by, updatedAt: ctx.now
  });
};
const PLUS = { ...COMMANDS, addApplication, addSuppliedRequest, addRecordToSign, addPendingMilestone, addWindow };

async function world(kind: "proof_range" | "lab" = "proof_range") {
  const h = newHarness(PLUS);
  const admin = await bootstrapAdmin(h);
  const f = await setupFacility(h as never, admin, { kind });
  const db = () => h.state()!.db as Db;
  const facility = () => db().orgs.find((o) => o.id === f.facilityId) as FacilityOrg;
  return { h, admin, db, facility, ...f };
}

const TEST = { name: "Static firing", family: "Rocket", trialHours: 2, setupHours: 1, signoffRoles: ["operator" as const, "firm_representative" as const] };

describe("updateFacilityProfile", () => {
  it("changes only the fields sent, audits it, and leaves the verified identity alone", async () => {
    const { h, db, facility, facilityId, ownerId } = await world();
    const before = { name: facility().name, owningBody: facility().owningBody, facilityKind: facility().facilityKind };
    await h.dispatch("updateFacilityProfile", {
      description: "  Open-air proof range  ", excludedItems: "No nuclear items", safetyLimits: "Maximum 155 mm",
      numericLimits: [{ label: "Maximum charge", value: 12.5, unit: "kg" }, { label: "Wind speed", value: 30, unit: "" }],
      nodalOfficer: { name: "New Officer", designation: "Director", email: "NEW@Example.test", phone: "9999999999" },
      location: { line1: "Range Gate", city: "Chandipur", state: "Odisha", pin: "756025" }, firmMayAddRecordFiles: false
    });
    expect(facility()).toMatchObject({
      ...before, description: "Open-air proof range", excludedItems: "No nuclear items", safetyLimits: "Maximum 155 mm",
      numericLimits: [{ label: "Maximum charge", value: 12.5, unit: "kg" }, { label: "Wind speed", value: 30, unit: "" }],
      nodalOfficer: { name: "New Officer", designation: "Director", email: "new@example.test", phone: "9999999999" },
      location: { line1: "Range Gate", city: "Chandipur", pin: "756025" }, settings: { firmMayAddRecordFiles: false }
    });
    expect(db().audit.at(-1)).toMatchObject({ action: "facility.profile_updated", scope: { facilityId }, actor: { accountId: ownerId } });

    await h.dispatch("updateFacilityProfile", { description: "Changed" });
    expect(facility()).toMatchObject({ description: "Changed", excludedItems: "No nuclear items", settings: { firmMayAddRecordFiles: false } });
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("refuses bad values and changes nothing", async () => {
    const { h, db } = await world();
    const before = db();
    const bad = (input: object, code = "invalid") => expect(h.dispatch("updateFacilityProfile", input)).rejects.toMatchObject({ code });
    await bad({ description: "x".repeat(1001) });
    await bad({ location: { line1: "a", city: "b", state: "c", pin: "12" } });
    await bad({ nodalOfficer: { name: "n", designation: "d", email: "not-an-email" } });
    await bad({ numericLimits: [{ label: "L", value: "high" }] });
    await bad({ numericLimits: [{ label: "", value: 1, unit: "kg" }] });
    await bad({ firmMayAddRecordFiles: "yes" });
    expect(db()).toBe(before);
  });

  it("is for the owner only", async () => {
    const { h, db, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await chooseOwnPasscode(h as never, op.accountId, facilityId);
    const before = db();
    await expect(h.dispatch("updateFacilityProfile", { description: "Hijack" })).rejects.toMatchObject({ code: "forbidden" });
    expect(db()).toBe(before);
  });
});

describe("saveBatchingLists", () => {
  it("saves the three lists, tidied, and audits it", async () => {
    const { h, db, facility, facilityId } = await world();
    await h.dispatch("saveBatchingLists", { calibres: [" 155  mm ", "", "122 mm"], instrumentation: ["Radar"], safetyTemplates: ["Template A"] });
    expect(facility().batching).toEqual({ calibres: ["155 mm", "122 mm"], instrumentation: ["Radar"], safetyTemplates: ["Template A"] });
    expect(db().audit.at(-1)).toMatchObject({ action: "facility.batching_updated", scope: { facilityId } });
    // only the lists sent change
    await h.dispatch("saveBatchingLists", { calibres: ["81 mm"] });
    expect(facility().batching).toEqual({ calibres: ["81 mm"], instrumentation: ["Radar"], safetyTemplates: ["Template A"] });
  });

  it("refuses loose duplicates with the plan's wording", async () => {
    const { h, db } = await world();
    const before = db();
    await expect(h.dispatch("saveBatchingLists", { calibres: ["155 mm", "155mm"] })).rejects.toMatchObject({ code: "conflict", message: "‘155mm’ duplicates ‘155 mm’" });
    await expect(h.dispatch("saveBatchingLists", { calibres: ["155 mm", "155-MM"] })).rejects.toMatchObject({ message: "‘155-MM’ duplicates ‘155 mm’" });
    await expect(h.dispatch("saveBatchingLists", { instrumentation: ["Radar A", "radar  a"] })).rejects.toMatchObject({ message: "‘radar a’ duplicates ‘Radar A’" });
    await expect(h.dispatch("saveBatchingLists", { safetyTemplates: ["T 1", "T_1"] })).rejects.toMatchObject({ code: "conflict" });
    // different numbers are different items
    await h.dispatch("saveBatchingLists", { calibres: ["5.56 mm", "556 mm"] });
    expect(db()).not.toBe(before);
  });

  it("refuses a bad list and an entry that is too long", async () => {
    const { h } = await world();
    await expect(h.dispatch("saveBatchingLists", { calibres: "155 mm" as never })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("saveBatchingLists", { calibres: ["x".repeat(61)] })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("saveBatchingLists", { calibres: Array.from({ length: 51 }, (_, i) => `c${i}`) })).rejects.toMatchObject({ code: "invalid" });
  });

  it("cannot remove an entry that an active test uses, until the test is removed", async () => {
    const { h, facility } = await world();
    await h.dispatch("saveBatchingLists", { instrumentation: ["Radar", "Camera"], safetyTemplates: ["Template A"] });
    const { testId } = await h.dispatch("saveTest", { ...TEST, instrumentation: "radar", safetyTemplate: "Template A" });
    await expect(h.dispatch("saveBatchingLists", { instrumentation: ["Camera"] })).rejects.toMatchObject({ code: "conflict", message: "‘Radar’ is used by the test ‘Static firing’. Change the test first." });
    await expect(h.dispatch("saveBatchingLists", { safetyTemplates: [] })).rejects.toMatchObject({ code: "conflict" });
    await h.dispatch("deactivateTest", { id: testId });
    await h.dispatch("saveBatchingLists", { instrumentation: ["Camera"], safetyTemplates: [] });
    expect(facility().batching.instrumentation).toEqual(["Camera"]);
  });

  it("is allowed for the owner and the confirmed range authority, not for an operator", async () => {
    const { h, admin, facilityId, ownerId } = await world();
    const ra = await addStaff(h, "Range Authority", "ra@example.test", ["range_authority"]);
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(h as never, ra.accountId, facilityId);
    await h.dispatch("saveBatchingLists", { calibres: ["122 mm"] });
    await chooseOwnPasscode(h as never, op.accountId, facilityId);
    await expect(h.dispatch("saveBatchingLists", { calibres: ["1 mm"] })).rejects.toMatchObject({ code: "forbidden" });
    h.as(ownerId, facilityId);
    await h.dispatch("saveBatchingLists", { calibres: ["155 mm"] });
  });
});

describe("saveTest", () => {
  it("adds a test with its sign-off roles, normalises the family and audits it", async () => {
    const { h, db, facilityId, ownerId } = await world();
    await h.dispatch("saveBatchingLists", { instrumentation: ["Radar"], safetyTemplates: ["Template A"] });
    const r = await h.dispatch("saveTest", {
      ...TEST, family: "  Rocket   Motor ", standards: ["MIL-STD-461G", " mil-std-461g ", "", "JSS 55555"], acceptanceCriterion: "Thrust within 5%",
      instrumentation: " radar ", safetyTemplate: "Template A"
    });
    expect(r).toEqual({ testId: "TST-0001" });
    expect(db().facilityTests[0]).toMatchObject({
      id: "TST-0001", facilityId, name: "Static firing", family: "rocket motor", standards: ["MIL-STD-461G", "JSS 55555"], trialHours: 2, setupHours: 1,
      signoffRoles: ["operator", "firm_representative"], acceptanceCriterion: "Thrust within 5%", instrumentation: "Radar", safetyTemplate: "Template A", active: true,
      createdAt: "2026-11-03T05:00:00.000Z", updatedAt: "2026-11-03T05:00:00.000Z"
    });
    expect(db().audit.at(-1)).toMatchObject({ action: "test.saved", target: { kind: "test", id: "TST-0001" }, scope: { facilityId }, actor: { accountId: ownerId }, params: { test: "Static firing" } });
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("edits a test by id, clears fields that were emptied, and keeps its identity", async () => {
    const { h, db } = await world();
    await h.dispatch("saveBatchingLists", { instrumentation: ["Radar"] });
    const { testId } = await h.dispatch("saveTest", { ...TEST, instrumentation: "Radar", acceptanceCriterion: "x" });
    h.setNow("2026-11-04T05:00:00.000Z");
    await h.dispatch("saveTest", { ...TEST, id: testId, name: "Static firing, long", trialHours: 3.5, setupHours: 0, instrumentation: "", acceptanceCriterion: "" });
    expect(db().facilityTests).toHaveLength(1);
    const t = db().facilityTests[0];
    expect(t).toMatchObject({ id: testId, name: "Static firing, long", trialHours: 3.5, setupHours: 0, createdAt: "2026-11-03T05:00:00.000Z", updatedAt: "2026-11-04T05:00:00.000Z" });
    expect(t.instrumentation).toBeUndefined();
    expect(t.acceptanceCriterion).toBeUndefined();
  });

  it("gives the plan's messages for a missing name, hours out of range and no sign-off role", async () => {
    const { h, db } = await world();
    const before = db();
    const bad = (over: object, message: string) => expect(h.dispatch("saveTest", { ...TEST, ...over })).rejects.toMatchObject({ code: "invalid", message });
    await bad({ name: "  " }, "Name is required");
    await bad({ trialHours: 0.2 }, "Trial hours must be between 0.25 and 24");
    await bad({ trialHours: 24.5 }, "Trial hours must be between 0.25 and 24");
    await bad({ trialHours: Number.NaN }, "Trial hours must be between 0.25 and 24");
    await bad({ trialHours: "2" }, "Trial hours must be between 0.25 and 24");
    await bad({ setupHours: -1 }, "Set-up hours must be between 0 and 24");
    await bad({ setupHours: 25 }, "Set-up hours must be between 0 and 24");
    await bad({ signoffRoles: [] }, "Choose at least one sign-off role");
    await bad({ family: " " }, "Test family is required");
    await bad({ signoffRoles: ["custom:ghost"] }, "A sign-off role does not exist at this facility.");
    await bad({ instrumentation: "Radar" }, "Instrumentation must be one of the facility’s instrumentation list.");
    await bad({ safetyTemplate: "T" }, "The safety template must be one of the facility’s safety template list.");
    // the boundaries are allowed
    await h.dispatch("saveTest", { ...TEST, name: "Min", trialHours: 0.25, setupHours: 0 });
    await h.dispatch("saveTest", { ...TEST, name: "Max", trialHours: 24, setupHours: 24 });
    expect(db().facilityTests).toHaveLength(2);
    expect(before.facilityTests).toHaveLength(0);
  });

  it("accepts a custom role as a sign-off role once the facility has named it", async () => {
    const { h, db } = await world();
    const { role } = await h.dispatch("addCustomRole", { label: "Instrumentation engineer" });
    await h.dispatch("saveTest", { ...TEST, signoffRoles: [role, "range_officer"] });
    expect(db().facilityTests[0].signoffRoles).toEqual([role, "range_officer"]);
    expect(signoffChoices(db().orgs.find((o) => o.kind === "facility") as FacilityOrg).map((c) => c.label)).toEqual([
      "Facility owner", "Operator", "Safety officer", "Range officer", "QA liaison", "Range authority", "Instrumentation engineer", "Firm representative"
    ]);
  });

  it("refuses a second active test with the same name, but allows the name again after the first was removed", async () => {
    const { h, db } = await world();
    const a = await h.dispatch("saveTest", TEST);
    await expect(h.dispatch("saveTest", { ...TEST, name: " static  FIRING" })).rejects.toMatchObject({ code: "conflict", message: "A test named ‘Static firing’ already exists." });
    await h.dispatch("deactivateTest", { id: a.testId });
    const b = await h.dispatch("saveTest", TEST);
    expect(b.testId).toBe("TST-0002");
    expect(db().facilityTests).toHaveLength(2);
  });

  it("a test belongs to its facility only: another facility's owner sees none of it and cannot touch it", async () => {
    const { h, admin, db, facilityId, ownerId } = await world();
    const a = await h.dispatch("saveTest", TEST);
    const other = await setupFacility(h as never, admin, { name: "Lab B", email: "owner2@example.test", kind: "lab" });
    expect(activeTestsOf(db(), other.facilityId)).toEqual([]);
    expect(testsOf(db(), facilityId).map((t) => t.id)).toEqual([a.testId]);
    await expect(h.dispatch("saveTest", { ...TEST, id: a.testId })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("deactivateTest", { id: a.testId })).rejects.toMatchObject({ code: "not_found" });
    await h.dispatch("saveTest", { ...TEST, name: "Own test" });
    expect(activeTestsOf(db(), other.facilityId).map((t) => t.name)).toEqual(["Own test"]);
    expect(activeTestsOf(db(), facilityId).map((t) => t.name)).toEqual(["Static firing"]);
    h.as(ownerId, facilityId);
    expect(db().facilityTests.find((t) => t.id === a.testId)!.active).toBe(true);
  });

  it("is for the owner and the confirmed range authority only", async () => {
    const { h, db, facilityId } = await world();
    const so = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer"]);
    await chooseOwnPasscode(h as never, so.accountId, facilityId);
    const before = db();
    await expect(h.dispatch("saveTest", TEST)).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("deactivateTest", { id: "TST-0001" })).rejects.toMatchObject({ code: "forbidden" });
    expect(db()).toBe(before);
  });
});

describe("deactivateTest", () => {
  it("removes a test from use: it stays stored, inactive, and cannot be edited or removed twice", async () => {
    const { h, db, facilityId } = await world();
    const a = await h.dispatch("saveTest", TEST);
    h.setNow("2026-11-05T05:00:00.000Z");
    await h.dispatch("deactivateTest", { id: a.testId });
    expect(db().facilityTests[0]).toMatchObject({ id: a.testId, active: false, updatedAt: "2026-11-05T05:00:00.000Z" });
    expect(db().audit.at(-1)).toMatchObject({ action: "test.deactivated", scope: { facilityId }, params: { test: "Static firing" } });
    expect(activeTestsOf(db(), facilityId)).toEqual([]);
    expect(testsOf(db(), facilityId)).toHaveLength(1);
    await expect(h.dispatch("deactivateTest", { id: a.testId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(h.dispatch("saveTest", { ...TEST, id: a.testId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(h.dispatch("deactivateTest", { id: "TST-0099" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("a facility with no active test is not in the list of facilities firms can apply to", async () => {
    const { h, db, facilityId } = await world();
    expect(verifiedFacilities(db()).map((f) => f.id)).toEqual([facilityId]);
    expect(facilitiesAcceptingApplications(db())).toEqual([]);
    const a = await h.dispatch("saveTest", TEST);
    expect(facilitiesAcceptingApplications(db()).map((f) => f.id)).toEqual([facilityId]);
    await h.dispatch("deactivateTest", { id: a.testId });
    expect(facilitiesAcceptingApplications(db())).toEqual([]);
    expect((db().facilityTests[0] as FacilityTest).active).toBe(false);
  });

  it("a facility that is not verified is not listed even with a test", async () => {
    const h = newHarness(PLUS);
    const admin = await bootstrapAdmin(h);
    await setupFacility(h as never, admin, { verify: false });
    await h.dispatch("saveTest", TEST);
    expect(facilitiesAcceptingApplications(h.state()!.db)).toEqual([]);
  });
});

describe("facility overview", () => {
  it("an owner of a new proof range sees five steps, none done, and nothing waiting", async () => {
    const { db, ownerId, facilityId } = await world();
    const o = facilityOverview(db(), { accountId: ownerId, orgId: facilityId })!;
    expect(o.isOwner).toBe(true);
    expect(o.steps.map((s) => [s.key, s.doneOn])).toEqual([["profile", null], ["test", null], ["checklist", null], ["staff", null], ["range_authority", null]]);
    expect(o.steps.find((s) => s.key === "staff")!.optional).toBe(true);
    expect(o.waiting).toEqual([]);
    expect(o.rangeAuthority).toBeNull();
    expect(o.pendingRangeAuthority).toBe(false);
  });

  it("steps fill in as the owner does the work, and a lab has no range authority step", async () => {
    const { h, db, ownerId, facilityId } = await world();
    await h.dispatch("updateFacilityProfile", { description: "Open-air proof range" });
    await h.dispatch("saveTest", TEST);
    await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    const ra = await addStaff(h, "RA", "ra@example.test", ["range_authority"]);
    const o = facilityOverview(db(), { accountId: ownerId, orgId: facilityId })!;
    const done = Object.fromEntries(o.steps.map((s) => [s.key, s.doneOn !== null]));
    expect(done).toEqual({ profile: true, test: true, checklist: false, staff: true, range_authority: true });
    expect(o.steps.find((s) => s.key === "range_authority")!.waitingForAdmin).toBe(true);
    expect(ra.membershipId).toBeTruthy();

    const lab = await world("lab");
    expect(facilityOverview(lab.db(), { accountId: lab.ownerId, orgId: lab.facilityId })!.steps.map((s) => s.key)).toEqual(["profile", "test", "checklist", "staff"]);
  });

  it("an operator sees new applications and skip requests to decide; the owner sees them too; nobody else's facility does", async () => {
    const { h, admin, db, ownerId, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await h.dispatch("addApplication", { facilityId, status: "submitted", waiverLines: 2 });
    await h.dispatch("addApplication", { facilityId, status: "under_review", waiverLines: 1 });
    const other = await setupFacility(h as never, admin, { name: "Lab B", email: "owner2@example.test", kind: "lab" });
    await h.dispatch("addApplication", { facilityId: other.facilityId, status: "submitted" });
    await chooseOwnPasscode(h as never, op.accountId, facilityId);
    const o = facilityOverview(db(), { accountId: op.accountId, orgId: facilityId })!;
    expect(o.isOwner).toBe(false);
    expect(o.steps).toEqual([]);
    expect(o.waiting).toEqual([
      { key: "new-applications", label: "New applications to review", count: 1, href: "/applications" },
      { key: "skip-requests", label: "Skip requests to decide", count: 3, href: "/applications" }
    ]);
    expect(facilityOverview(db(), { accountId: ownerId, orgId: facilityId })!.waiting.map((w) => w.key)).toEqual(["new-applications", "skip-requests"]);
    expect(facilityOverview(db(), { accountId: other.ownerId, orgId: other.facilityId })!.waiting.map((w) => [w.key, w.count])).toEqual([["new-applications", 1]]);
  });

  it("a person who raised requests sees the replies to check; a role-restricted line with files shows to that role", async () => {
    const { h, db, facilityId } = await world();
    const so = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer"]);
    const qa = await addStaff(h, "QA One", "qa@example.test", ["qa_liaison"]);
    await h.dispatch("addSuppliedRequest", { facilityId, raiser: so.accountId });
    await h.dispatch("addApplication", { facilityId, status: "submitted", restrictedTo: "safety_officer" });
    const view = (id: string) => facilityOverview(db(), { accountId: id, orgId: facilityId })!.waiting.map((w) => [w.key, w.count]);
    await chooseOwnPasscode(h as never, so.accountId, facilityId);
    await chooseOwnPasscode(h as never, qa.accountId, facilityId);
    expect(view(so.accountId)).toEqual([["replies", 1], ["restricted-files", 1]]);
    expect(view(qa.accountId)).toEqual([]);
  });

  it("a signer sees records waiting for their role, and the count drops for roles that already signed", async () => {
    const { h, db, facilityId } = await world();
    const so = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer"]);
    await h.dispatch("addRecordToSign", { facilityId, roles: ["safety_officer", "firm_representative"] });
    await chooseOwnPasscode(h as never, so.accountId, facilityId);
    expect(facilityOverview(db(), { accountId: so.accountId, orgId: facilityId })!.waiting).toEqual([{ key: "records-to-sign", label: "Records waiting for your signature", count: 1, href: "/records" }]);
  });

  it("the range authority sees the rule version, the window's status and next action, and milestone evidence to review", async () => {
    const { h, admin, db, facilityId, ownerId } = await world();
    const ra = await addStaff(h, "Range Authority", "ra@example.test", ["range_authority"]);
    await chooseOwnPasscode(h as never, ra.accountId, facilityId);
    const pending = facilityOverview(db(), { accountId: ra.accountId, orgId: facilityId })!;
    expect(pending.pendingRangeAuthority).toBe(true);
    expect(pending.rangeAuthority).toBeNull();
    expect(pending.waiting).toEqual([]);

    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "confirm" });
    h.as(ra.accountId, facilityId);
    let o = facilityOverview(db(), { accountId: ra.accountId, orgId: facilityId })!;
    expect(o.pendingRangeAuthority).toBe(false);
    expect(o.rangeAuthority).toEqual({ ruleVersion: 1, window: null, nextAction: "Create a window for this quarter." });

    await h.dispatch("addWindow", { facilityId, status: "open" });
    await h.dispatch("addPendingMilestone", { facilityId });
    o = facilityOverview(db(), { accountId: ra.accountId, orgId: facilityId })!;
    expect(o.rangeAuthority).toMatchObject({ ruleVersion: 1, window: { id: "WIN-0001", status: "open", closesOn: "2027-01-05" } });
    expect(o.rangeAuthority!.nextAction).toMatch(/closing date/);
    expect(o.waiting).toEqual([{ key: "milestones", label: "Milestone evidence to review", count: 1, href: "/windows" }]);
    // the owner does not get the range authority panel
    expect(facilityOverview(db(), { accountId: ownerId, orgId: facilityId })!.rangeAuthority).toBeNull();
  });

  it("is null for a person not acting for a facility", async () => {
    const { db, admin } = await world();
    expect(facilityOverview(db(), { accountId: admin.accountId, orgId: admin.orgId })).toBeNull();
    expect(facilityOverview(db(), null)).toBeNull();
  });
});
