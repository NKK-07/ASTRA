// T-092 (docs/plan.md section 8) through the real dispatcher on fake-indexeddb and the real route handlers. Names are what the
// tester types; none exist in code. Steps 1 to 12 are here (M1-16, M2-16); M3-11 and M4-12 append steps 13 to 31 at the marked line.
// Step 3 is split: the first block asserts the empty platform layer step 3 starts from, and the M2 block publishes the line.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as keyGET } from "@/app/api/v1/key/route";
import { createBackup, importBackup } from "@/lib/client/backup";
import { getBytes, putBytes } from "@/lib/client/blobs";
import { buildDefinitionBlob } from "@/lib/client/definition";
import { openFileLogged } from "@/lib/client/files";
import { __resetLoaderForTests, idbStorage } from "@/lib/client/idb";
import { groupByStage, splitByApplicability } from "@/lib/core/checklist";
import { fact, type ConditionFacts } from "@/lib/core/condition";
import { verifyPasscode } from "@/lib/core/passcode";
import { searchFacilities } from "@/lib/core/search";
import { sha256Hex } from "@/lib/core/sha256";
import { COMMANDS } from "@/lib/domain/commands";
import type { LineDraftInput } from "@/lib/domain/commands/checklist";
import { activeRoles, can } from "@/lib/domain/permissions";
import type { Db } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { sealKeyNotice } from "@/lib/domain/views/admin";
import { auditPage } from "@/lib/domain/views/audit";
import { definitionFileName, exportDefinition, mergedPublished, previewMerge, publishedVersions } from "@/lib/domain/views/checklist";
import { directoryEntries, verifiedFacilities } from "@/lib/domain/views/directory";
import { guideStages } from "@/lib/domain/views/guide";
import { verificationSummary } from "@/lib/domain/views/registration";
import { landingMode, resolveSession, signInGroups } from "@/lib/domain/views/session";
import { navFor } from "@/lib/domain/views/nav";
import { __resetKeysForTests } from "@/lib/server/keys";
import { addStaff, facilityInput, fileInput, firmInput, newHarness, openAnotherTab, quickHash, uniqueDbName } from "./helpers";

const h = newHarness(COMMANDS);
const db = (): Db => h.state()!.db;

/** After every step: the document survives a JSON round trip unchanged, validates, and is what IndexedDB holds. */
async function checkInvariants(): Promise<void> {
  // strict: a field that is undefined (or a Date, Map, class instance) survives IndexedDB but not JSON, so it must fail here
  expect(JSON.parse(JSON.stringify(db()))).toStrictEqual(db());
  expect(validateDb(db())).toEqual([]);
  const stored = await h.raw();
  expect(stored.data).toEqual(db());
  expect(stored.rev).toBe(h.state()!.rev);
}

let admin = { accountId: "", orgId: "" };
let two = { accountId: "", membershipId: "" };
let obs = { accountId: "", membershipId: "" };

beforeAll(async () => { await h.storage.load(); });
afterAll(() => __resetLoaderForTests());

describe("T-092 steps 1 to 4", () => {
  it("starts completely empty: no accounts, no organisations, no audit, set-up offered", async () => {
    const { db: empty } = await h.storage.load();
    for (const [k, v] of Object.entries(empty)) {
      if (Array.isArray(v)) expect(v, k).toEqual([]);
    }
    expect(empty.counters).toEqual({});
    expect(landingMode(empty, null)).toBe("setup");
    expect(signInGroups(empty)).toEqual([]);
    expect(navFor(empty, null)).toEqual([]);
  });

  it("step 1: first admin sets up the platform and is signed in", async () => {
    const r = await h.dispatch("bootstrapPlatform", {
      name: "Admin One", email: "admin1@example.test", passcode: await quickHash("admin-one-passcode"), orgName: "Platform (MoD)"
    });
    expect(r).toEqual({ accountId: "ACC-0001", orgId: "ORG-0001" });
    admin = r;
    h.as(r.accountId, r.orgId);
    await h.dispatch("recordSignIn", { accountId: r.accountId, orgId: r.orgId });

    const d = db();
    expect(d.accounts.map((a) => a.id)).toEqual(["ACC-0001"]);
    expect(d.orgs).toMatchObject([{ id: "ORG-0001", kind: "platform", name: "Platform (MoD)", verification: { status: "verified", history: [{ kind: "bootstrapped" }] } }]);
    expect(d.memberships).toMatchObject([{ id: "MEM-0001", accountId: "ACC-0001", orgId: "ORG-0001", grants: [{ role: "platform_admin", status: "active" }] }]);
    expect(d.checklistLayers).toMatchObject([{ id: "platform", kind: "platform", versions: [] }]);
    expect(d.audit.map((e) => e.action)).toEqual(["platform.bootstrapped", "auth.signed_in"]);
    expect(d.audit.every((e) => e.actor?.accountId === "ACC-0001" && e.actor.name === "Admin One" && e.actor.orgName === "Platform (MoD)")).toBe(true);
    expect(resolveSession(d, { accountId: "ACC-0001", orgId: "ORG-0001" })).not.toBeNull();
    expect(landingMode(d, { accountId: "ACC-0001", orgId: "ORG-0001" })).toBe("signed_in");
    // the platform cannot be set up twice
    h.as(null);
    await expect(h.dispatch("bootstrapPlatform", { name: "Other", email: "other@example.test", passcode: await quickHash("another-passcode"), orgName: "Second" }))
      .rejects.toMatchObject({ code: "conflict" });
    h.as(admin.accountId, admin.orgId);
    await checkInvariants();
  });

  it("step 2: the admin adds Admin Two and Oversight One; both must choose a passcode at first sign-in", async () => {
    two = await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two-pass") });
    obs = await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs-pass") });
    expect(two).toEqual({ accountId: "ACC-0002", membershipId: "MEM-0002" });
    expect(obs).toEqual({ accountId: "ACC-0003", membershipId: "MEM-0003" });

    const d = db();
    expect(d.accounts.slice(1)).toMatchObject([
      { id: "ACC-0002", mustChangePasscode: true, createdBy: "ACC-0001" }, { id: "ACC-0003", mustChangePasscode: true, createdBy: "ACC-0001" }
    ]);
    expect(d.memberships.slice(1).map((m) => m.grants[0].role)).toEqual(["platform_admin", "mod_oversight"]);
    expect(d.audit.slice(2).map((e) => e.action)).toEqual(["account.created", "member.added", "account.created", "member.added"]);
    expect(d.audit.slice(2).every((e) => e.actor?.accountId === "ACC-0001")).toBe(true);
    // the plain initial passcodes are never stored
    expect(JSON.stringify(d)).not.toContain("initial-two-pass");
    expect(JSON.stringify(d)).not.toContain("initial-obs-pass");
    await checkInvariants();
  });

  it("step 2 (continued): each new person signs in, is forced to change passcode, and their changes are audited under their own name", async () => {
    for (const [who, initial, chosen] of [[two, "initial-two-pass", "admin-two-own-pass"], [obs, "initial-obs-pass", "obs-one-own-pass"]] as const) {
      h.as(null);
      const account = () => db().accounts.find((a) => a.id === who.accountId)!;
      expect(await verifyPasscode("wrong-passcode", account().passcode)).toBe(false);
      expect(await verifyPasscode(initial, account().passcode)).toBe(true);
      const r = await h.dispatch("recordSignIn", { accountId: who.accountId, orgId: admin.orgId });
      expect(r).toEqual({ mustChangePasscode: true });
      h.as(who.accountId, admin.orgId);
      // until the passcode is changed the account has no capabilities
      await expect(h.dispatch("addPlatformMember", { name: "X", email: "x@example.test", role: "platform_admin", passcode: await quickHash("some-passcode") }))
        .rejects.toMatchObject({ code: "forbidden" });
      await h.dispatch("changePasscode", { previousHashB64: account().passcode.hashB64, passcode: await quickHash(chosen) });
      expect(account().mustChangePasscode).toBe(false);
      expect(await verifyPasscode(chosen, account().passcode)).toBe(true);
      expect(await verifyPasscode(initial, account().passcode)).toBe(false);
    }
    const signIns = db().audit.filter((e) => e.action === "auth.signed_in" && e.actor?.accountId !== "ACC-0001").map((e) => e.actor?.name);
    expect(signIns).toEqual(["Admin Two", "Oversight One"]);
    const changes = db().audit.filter((e) => e.action === "auth.passcode_changed").map((e) => e.actor?.name);
    expect(changes).toEqual(["Admin Two", "Oversight One"]);
    await checkInvariants();
  });

  it("step 3 starts from an empty platform layer (publishing arrives with the checklist commands in M2)", async () => {
    const layer = db().checklistLayers.find((l) => l.kind === "platform")!;
    expect(layer.versions).toEqual([]);
    expect(layer.draft).toEqual({ lines: [], questions: [], overrides: [] });
    await checkInvariants();
  });

  it("step 4: Admin One signs out; the landing page now offers the visitor actions; the sign-in list shows all three people", async () => {
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("recordSignOut", undefined);
    expect(db().audit.at(-1)).toMatchObject({ action: "auth.signed_out", actor: { name: "Admin One", orgName: "Platform (MoD)" } });
    h.as(null);

    expect(landingMode(db(), null)).toBe("visitor");
    expect(navFor(db(), null)).toEqual([]);
    const groups = signInGroups(db());
    expect(groups).toHaveLength(1);
    expect(groups[0].orgName).toBe("Platform (MoD)");
    expect(groups[0].accounts.map((a) => a.name)).toEqual(["Admin One", "Admin Two", "Oversight One"]);
    expect(groups[0].accounts.some((a) => a.mustChangePasscode)).toBe(false);

    // the audit log as Admin One sees it: real actors, newest first, nothing dropped
    const log = auditPage(db(), { accountId: admin.accountId, orgId: admin.orgId }, 1);
    expect(log.total).toBe(db().audit.length);
    expect(log.rows[0]).toMatchObject({ action: "Signed out", who: { name: "Admin One", org: "Platform (MoD)", roles: "Platform admin" } });
    expect(log.rows.at(-1)!.action).toBe("Set up the platform Platform (MoD)");
    await checkInvariants();
  });

  // Regenerates tests/fixtures/db-v1.json (WRITE_FIXTURE=1 npx vitest run tests/e2e.test.ts). The file is the stored
  // record of schema version 1 as steps 1 to 4 leave it; the first schema bump (M2) migrates it in tests/fixtures.test.ts.
  it.runIf(process.env.WRITE_FIXTURE === "1")("writes tests/fixtures/db-v1.json", async () => {
    const stored = await h.raw();
    expect(stored.schemaVersion).toBe(1);
    fs.mkdirSync(path.join(__dirname, "fixtures"), { recursive: true });
    fs.writeFileSync(path.join(__dirname, "fixtures", "db-v1.json"), JSON.stringify({ schemaVersion: stored.schemaVersion, rev: stored.rev, data: stored.data }, null, 2) + String.fromCharCode(10));
  });

  it("a backup of steps 1 to 4 restores in a fresh browser and Admin Two can sign in with the passcode they chose", async () => {
    const backup = await createBackup(h.state()!, { name: h.name });
    expect(backup.files).toBe(0);
    const other = newHarness(COMMANDS, { name: uniqueDbName() });
    const restored = await importBackup(backup.blob, { name: other.name, actor: null });
    // the restored document is the original plus the one audit entry that records the import
    expect(restored.db).toEqual({ ...db(), audit: [...db().audit, restored.db.audit.at(-1)], counters: { ...db().counters, AUD: db().counters.AUD + 1 } });
    expect(restored.db.audit.at(-1)).toMatchObject({ action: "backup.imported", actor: null, params: { note: "restored on an empty browser", auditBefore: 0, auditAfter: db().audit.length } });
    const { db: loaded } = await other.storage.load();
    const account = loaded.accounts.find((a) => a.email === "admin2@example.test")!;
    expect(await verifyPasscode("admin-two-own-pass", account.passcode)).toBe(true);
    expect(validateDb(loaded)).toEqual([]);
  });
});

// ============================================================================================================================
// Steps 3 (publishing, which needed the M2 checklist commands) and 5 to 12 of section 8 (M2-16). Everything is typed in through the
// real dispatcher; the ids below are the ones the plan's script predicts for a fresh browser in this order.
//
// People and organisations created here are kept in module-level variables so steps 13 onward (M3-11, M4-12), which are
// appended to this file below the marked line, can act as them.
// ============================================================================================================================
let owner = { accountId: "", facilityId: "" };                       // Owner One, Proof Range A (ORG-0002)
let staff = { operator: "", safety: "", rangeOfficer: "", authority: "", authorityMembership: "" }; // account ids ACC-0005 to ACC-0008
let firmAdmin = { accountId: "", firmId: "" };                       // Firm Admin A, Alpha Defence Pvt Ltd (ORG-0003)
let docs = { pan: "", sanction: "", large: "", milestone: "" };      // DOC-0001 to DOC-0004
let largeFile = { sha256: "", size: 0 };                              // the 10 MB document of step 10
const asAdminOne = () => h.as(admin.accountId, admin.orgId);
const asAdminTwo = () => h.as(two.accountId, admin.orgId);
const asOwner = () => h.as(owner.accountId, owner.facilityId);
const asFirmAdmin = () => h.as(firmAdmin.accountId, firmAdmin.firmId);

/** Facts a firm has told so far; the preview of step 7 toggles one of them. */
const facts = (over: ConditionFacts = {}): ConditionFacts => ({ ...over });

const checklistLine = (name: string, over: Partial<LineDraftInput> = {}): LineDraftInput => ({
  name, reason: `The facility needs ${name.toLowerCase()} before it can go on.`, type: "file", requirement: "required", stage: "apply",
  condition: { op: "always" }, visibleToRoles: [], ...over
});

describe("T-092 steps 3 to 12: organisations and definitions", () => {
  it("step 3: Admin One publishes the platform line 'Unclassified data declaration' (version 1, 1 line added)", async () => {
    asAdminOne();
    const r = await h.dispatch("editChecklistDraft", {
      lines: [checklistLine("Unclassified data declaration", { type: "declaration", declarationText: "All information and files I provide are unclassified.", reason: "Prototype data must be unclassified." })],
      questions: []
    });
    expect(r.lineKeys).toEqual(["P-1"]);
    const published = await h.dispatch("publishChecklist", undefined);
    expect(published).toEqual({ version: 1, summary: { added: 1, changed: 0, removed: 0 } });
    expect(db().checklistLayers.find((l) => l.kind === "platform")!.versions).toHaveLength(1);
    expect(db().audit.at(-1)).toMatchObject({ action: "checklist.published", actor: { name: "Admin One" } });
    await checkInvariants();
  });

  it("step 4: signed out, the guide shows stages 1 and 2 done, and set-up is already done", () => {
    h.as(null);
    const stages = guideStages(db());
    expect(stages.slice(0, 2).map((s) => s.state)).toEqual(["done", "done"]);
    expect(stages[2]).toMatchObject({ state: "next", link: { href: "/register/facility" } });
  });

  it("step 5: Owner One registers Proof Range A; it is pending and has its layer and rule v1", async () => {
    h.as(null);
    owner = await h.dispatch("registerFacility", await facilityInput({ email: "owner1@example.test" }));
    expect(owner).toEqual({ accountId: "ACC-0004", facilityId: "ORG-0002" });
    const d = db();
    expect(d.orgs.at(-1)).toMatchObject({ id: "ORG-0002", kind: "facility", name: "Proof Range A", owningBody: "DRDO", facilityKind: "proof_range", verification: { status: "pending" } });
    expect(d.orgs.at(-1)).toMatchObject({ authorisingLetter: { name: "authorising-letter.pdf", declaredUnclassified: { accountId: "ACC-0004" } } });
    expect(d.memberships.at(-1)).toMatchObject({ id: "MEM-0004", accountId: "ACC-0004", orgId: "ORG-0002", grants: [{ role: "facility_owner", status: "active" }] });
    expect(d.checklistLayers.map((l) => l.id)).toEqual(["platform", "ORG-0002"]);
    expect(d.priorityRules).toMatchObject([{ facilityId: "ORG-0002", version: 1, createdBy: null, note: "AstraTest defaults, not SOP" }]);
    expect(d.audit.at(-1)).toMatchObject({ action: "org.registered", scope: { facilityId: "ORG-0002" }, actor: { name: "Owner One", orgName: "Proof Range A" } });
    expect(verifiedFacilities(d)).toEqual([]);
    await checkInvariants();
  });

  it("step 6: Owner One lists calibre, instrumentation and safety template ('122mm' is a duplicate), then adds the test Static firing", async () => {
    asOwner();
    await expect(h.dispatch("saveBatchingLists", { calibres: ["122 mm", "122mm"] })).rejects.toMatchObject({ code: "conflict", message: "‘122mm’ duplicates ‘122 mm’" });
    expect(db().orgs.find((o) => o.id === "ORG-0002")).toMatchObject({ batching: { calibres: [] } });
    await h.dispatch("saveBatchingLists", { calibres: ["122 mm"], instrumentation: ["Thrust stand"], safetyTemplates: ["RK-1"] });
    const r = await h.dispatch("saveTest", {
      name: "Static firing", family: "rocket", standards: ["MIL-STD-810H"], trialHours: 1.5, setupHours: 2,
      signoffRoles: ["range_officer", "safety_officer", "firm_representative"],
      acceptanceCriterion: "Thrust curve recorded for full burn", instrumentation: "Thrust stand", safetyTemplate: "RK-1"
    });
    expect(r).toEqual({ testId: "TST-0001" });
    expect(db().facilityTests).toMatchObject([{ id: "TST-0001", facilityId: "ORG-0002", name: "Static firing", family: "rocket", trialHours: 1.5, setupHours: 2, instrumentation: "Thrust stand", safetyTemplate: "RK-1", active: true }]);
    expect(db().audit.slice(-2).map((e) => e.action)).toEqual(["facility.batching_updated", "test.saved"]);
    expect(db().audit.slice(-2).every((e) => e.scope.facilityId === "ORG-0002" && e.actor?.name === "Owner One")).toBe(true);
    // a facility that is not verified is not in the directory even with a test
    expect(directoryEntries(db())).toEqual([]);
    await checkInvariants();
  });

  it("step 7: Owner One writes F-1 to F-3; P-1 cannot be made optional; the preview hides and shows F-3; publish; export; re-import into a draft", async () => {
    asOwner();
    const lines = [
      checklistLine("Trial plan"),
      checklistLine("Sanction letter", { condition: fact("funded_scheme") }),
      checklistLine("MSDS for energetic material", { stage: "before_trial", condition: fact("energetic_item"), visibleToRoles: ["safety_officer"] })
    ];
    // making P-1 optional is refused with the reason, and nothing is stored
    await expect(h.dispatch("editChecklistDraft", { lines, questions: [], overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "optional" }] }))
      .rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("cannot be made optional") });
    expect(db().checklistLayers.find((l) => l.id === "ORG-0002")!.draft.lines).toEqual([]);

    const r = await h.dispatch("editChecklistDraft", { lines, questions: [] });
    expect(r.lineKeys).toEqual(["F-1", "F-2", "F-3"]);

    // Preview as a firm over the draft: energetic No hides F-3, Yes shows it under "Before the trial"
    const layer = db().checklistLayers.find((l) => l.id === "ORG-0002")!;
    const f3 = (energetic: boolean) => previewMerge(db(), layer, facts({ energeticItem: energetic })).lines.find((l) => l.mergedKey === "facility:F-3")!;
    expect(f3(false).applies).toBe(false);
    expect(splitByApplicability(previewMerge(db(), layer, facts({ energeticItem: false })).lines).doesNotApply.map((l) => l.mergedKey)).toContain("facility:F-3");
    expect(f3(true)).toMatchObject({ applies: true, stage: "before_trial" });
    expect(groupByStage(previewMerge(db(), layer, facts({ energeticItem: true })).lines).before_trial.map((l) => l.mergedKey)).toContain("facility:F-3");
    // until it is published, firms see only the platform default
    expect(mergedPublished(db(), "ORG-0002", facts()).map((l) => l.mergedKey)).toEqual(["platform:P-1"]);

    const published = await h.dispatch("publishChecklist", undefined);
    expect(published).toEqual({ version: 1, summary: { added: 3, changed: 0, removed: 0 } });
    expect(db().audit.at(-1)).toMatchObject({ action: "checklist.published", scope: { facilityId: "ORG-0002" }, actor: { name: "Owner One" } });
    expect(mergedPublished(db(), "ORG-0002", facts({ energeticItem: true })).map((l) => [l.mergedKey, l.sourceLabel])).toEqual([
      ["platform:P-1", "Platform default"], ["facility:F-1", "Proof Range A"], ["facility:F-2", "Proof Range A"], ["facility:F-3", "Proof Range A"]
    ]);
    expect(publishedVersions(db(), "ORG-0002")).toEqual({ platform: 1, facility: 1 });

    // Export definition: a .json file downloads; it re-imports into a draft and publishes nothing
    const def = exportDefinition(db(), { accountId: owner.accountId, orgId: owner.facilityId }, "2026-11-03T05:00:00.000Z");
    expect(def).toMatchObject({ format: "astratest-checklist", formatVersion: 1, layerKind: "facility" });
    expect(def.lines.map((l) => l.name)).toEqual(["Trial plan", "Sanction letter", "MSDS for energetic material"]);
    expect(definitionFileName({ label: "Proof Range A", kind: "facility" })).toMatch(/\.json$/);
    const blob = await buildDefinitionBlob(def, { name: h.name });
    expect(blob.type).toBe("application/json");
    expect(JSON.parse(await blob.text())).toMatchObject({ format: "astratest-checklist", lines: expect.any(Array) });
    const imported = await h.dispatch("importChecklistDraft", { definition: JSON.parse(await blob.text()) });
    expect(imported).toMatchObject({ lines: 3 });
    const after = db().checklistLayers.find((l) => l.id === "ORG-0002")!;
    expect(after.versions).toHaveLength(1);
    expect(after.draft.lines.map((l) => l.key)).toEqual(["F-4", "F-5", "F-6"]);
    await h.dispatch("discardChecklistDraft", undefined);
    expect(db().checklistLayers.find((l) => l.id === "ORG-0002")!.draft.lines.map((l) => l.key)).toEqual(["F-1", "F-2", "F-3"]);
    await checkInvariants();
  });

  it("step 8: Owner One adds an operator, a safety officer, a range officer and a range authority; the authority waits for confirmation", async () => {
    asOwner();
    const operator = await addStaff(h, "Operator One", "operator1@example.test", ["operator"]);
    const safety = await addStaff(h, "Safety One", "safety1@example.test", ["safety_officer"]);
    const rangeOfficer = await addStaff(h, "Range Officer One", "range1@example.test", ["range_officer"]);
    const authority = await addStaff(h, "Authority One", "authority1@example.test", ["range_authority"]);
    expect([operator, safety, rangeOfficer, authority]).toEqual([
      { accountId: "ACC-0005", membershipId: "MEM-0005" }, { accountId: "ACC-0006", membershipId: "MEM-0006" },
      { accountId: "ACC-0007", membershipId: "MEM-0007" }, { accountId: "ACC-0008", membershipId: "MEM-0008" }
    ]);
    staff = { operator: operator.accountId, safety: safety.accountId, rangeOfficer: rangeOfficer.accountId, authority: authority.accountId, authorityMembership: authority.membershipId };
    const d = db();
    expect(d.accounts.slice(4, 8).every((a) => a.mustChangePasscode && a.createdBy === "ACC-0004")).toBe(true);
    expect(d.memberships.find((m) => m.id === "MEM-0008")!.grants).toMatchObject([{ role: "range_authority", status: "pending_confirmation" }]);
    // the pending authority has no range authority capability, and the guide says an admin must confirm
    expect(can(d, { accountId: staff.authority, orgId: owner.facilityId }, "facility.edit_rule")).toBe(false);
    expect(guideStages(d)[3]).toMatchObject({ state: "not_yet" });
    expect(d.audit.filter((e) => e.action === "member.added").slice(-4).every((e) => e.actor?.accountId === "ACC-0004" && e.scope.facilityId === "ORG-0002")).toBe(true);
    await checkInvariants();
  });

  it("step 9: Firm Admin A registers Alpha Defence Pvt Ltd without a CIN; /facilities lists no facility yet", async () => {
    h.as(null);
    firmAdmin = await h.dispatch("registerFirm", await firmInput({ email: "firma@example.test" }));
    expect(firmAdmin).toEqual({ accountId: "ACC-0009", firmId: "ORG-0003" });
    const d = db();
    expect(d.orgs.at(-1)).toMatchObject({ id: "ORG-0003", kind: "firm", name: "Alpha Defence Pvt Ltd", firmType: "startup", evidenceDocIds: ["DOC-0001"], verification: { status: "pending" } });
    expect((d.orgs.at(-1) as { cin?: string }).cin).toBeUndefined();
    expect(d.firmDocuments).toMatchObject([{ id: "DOC-0001", firmId: "ORG-0003", type: "pan", file: { name: "pan-copy.pdf" } }]);
    expect(d.memberships.at(-1)).toMatchObject({ id: "MEM-0009", orgId: "ORG-0003", grants: [{ role: "firm_admin" }] });
    expect(d.audit.at(-1)).toMatchObject({ action: "org.registered", scope: { firmId: "ORG-0003" } });
    expect(verifiedFacilities(d)).toEqual([]);
    expect(directoryEntries(d)).toEqual([]);
    docs.pan = "DOC-0001";
    await checkInvariants();
  });

  it("step 10: Firm Admin A adds a sanction letter, a 10 MB file and a milestone schedule, an iDEX scheme link and two products", async () => {
    asFirmAdmin();
    const sanction = await h.dispatch("addFirmDocument", { type: "sanction_letter", number: "SAN-001", file: await fileInput("sanction-letter.pdf", "sanction letter bytes") });
    // a real 10 MB file: fingerprinted and stored in the browser's file store before the command sees only its description
    const bytes = new Uint8Array(10 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i += 4096) bytes[i] = (i / 4096) % 251;
    const stored = await putBytes(bytes, "application/octet-stream", { name: h.name });
    largeFile = stored;
    const large = await h.dispatch("addFirmDocument", { type: "other", title: "Large supporting file", file: { sha256: stored.sha256, name: "large-file.bin", size: stored.size, mime: "application/octet-stream", unclassified: true } });
    const milestone = await h.dispatch("addFirmDocument", { type: "milestone_schedule", file: await fileInput("milestone-schedule.pdf", "milestone schedule bytes") });
    expect([sanction.documentId, large.documentId, milestone.documentId]).toEqual(["DOC-0002", "DOC-0003", "DOC-0004"]);
    docs = { pan: "DOC-0001", sanction: sanction.documentId, large: large.documentId, milestone: milestone.documentId };

    const link = await h.dispatch("saveSchemeLink", { scheme: "idex", reference: "IDEX-2026-01", sanctionDocId: docs.sanction });
    expect(link).toEqual({ schemeLinkId: "SCH-0001" });
    const p1 = await h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket motor", energetic: true });
    const p2 = await h.dispatch("saveProduct", { name: "Ground sensor", category: "Sensor", energetic: false });
    expect([p1.productId, p2.productId]).toEqual(["PRD-0001", "PRD-0002"]);

    expect(db().audit.filter((e) => e.action === "document.added").length).toBe(3);
    expect(db().audit.filter((e) => e.action === "scheme_link.saved" || e.action === "product.saved").map((e) => e.action)).toEqual(["scheme_link.saved", "product.saved", "product.saved"]);
    expect(db().audit.slice(-6).every((e) => e.scope.firmId === "ORG-0003" && e.actor?.name === "Firm Admin A")).toBe(true);
    await checkInvariants();

    // reload in "another tab": the document is the same and the 10 MB file's bytes still hash to the same fingerprint
    openAnotherTab();
    const { db: reloaded } = await idbStorage(h.name).load();
    expect(reloaded.firmDocuments.find((d) => d.id === docs.large)!.file).toMatchObject({ sha256: largeFile.sha256, size: 10 * 1024 * 1024 });
    const back = await getBytes(largeFile.sha256, { name: h.name });
    expect(back).not.toBeNull();
    expect(back!.byteLength).toBe(10 * 1024 * 1024);
    expect(await sha256Hex(back!)).toBe(largeFile.sha256);
  });

  it("step 11: Admin Two opens the PAN copy, verifies the firm and the facility, and confirms Authority One", async () => {
    asAdminTwo();
    const pan = db().firmDocuments.find((d) => d.id === docs.pan)!;
    const bytes = new TextEncoder().encode("%PDF-1.7 pan").buffer as ArrayBuffer;
    const tab = { closed: false, close() { this.closed = true; }, location: { href: "" } };
    const r = await openFileLogged(pan.file, { kind: "registration_evidence", id: pan.id }, (i) => h.dispatch("logFileAccess", i),
      { open: () => tab, getBytes: async () => bytes, download: () => undefined, createObjectURL: () => "blob:pan", revokeLater: () => undefined });
    expect(r.status).toBe("opened");
    expect(db().accessLog).toMatchObject([{ id: "ACX-0001", viewerKind: "platform_admin", firmId: "ORG-0003", viewer: { name: "Admin Two" }, file: { name: "pan-copy.pdf" } }]);

    const note = "Registration documents checked by a person; no registry lookup";
    await h.dispatch("decideVerification", { orgId: "ORG-0003", decision: "verify", note });
    await h.dispatch("decideVerification", { orgId: "ORG-0002", decision: "verify", note });
    const d = db();
    expect(d.orgs.filter((o) => o.kind !== "platform").map((o) => [o.id, o.verification.status])).toEqual([["ORG-0002", "verified"], ["ORG-0003", "verified"]]);
    expect(verificationSummary(d.orgs.find((o) => o.id === "ORG-0003")!).event).toMatchObject({ note, by: { name: "Admin Two", orgName: "Platform (MoD)" } });

    await h.dispatch("confirmRoleGrant", { membershipId: staff.authorityMembership, role: "range_authority", decision: "confirm" });
    expect(db().memberships.find((m) => m.id === "MEM-0008")!.grants).toMatchObject([{ role: "range_authority", status: "active", decidedBy: { name: "Admin Two" } }]);
    expect(activeRoles(db(), staff.authority, owner.facilityId)).toEqual(["range_authority"]);
    // the role is active, but Authority One still has to choose a passcode at first sign-in (step 21) before acting
    expect(can(db(), { accountId: staff.authority, orgId: owner.facilityId }, "facility.edit_rule")).toBe(false);
    expect(db().audit.filter((e) => e.action === "org.verified" || e.action === "role.confirmed").map((e) => [e.action, e.actor?.name])).toEqual([
      ["org.verified", "Admin Two"], ["org.verified", "Admin Two"], ["role.confirmed", "Admin Two"]
    ]);
    expect(db().audit.filter((e) => e.action === "org.verified").map((e) => e.scope)).toEqual([{ firmId: "ORG-0003" }, { facilityId: "ORG-0002" }]);

    // the verified facility with a test is now in the directory, found by the search 'static'
    expect(verifiedFacilities(db()).map((f) => f.name)).toEqual(["Proof Range A"]);
    expect(searchFacilities(directoryEntries(db()), "static").map((f) => f.name)).toEqual(["Proof Range A"]);
    // no admin may verify an organisation they belong to, and the registrants cannot verify either
    await checkInvariants();
  });

  it("step 12: Oversight One sees the 'No data yet' ministry state, has no verification access, and the guide shows stages 1 to 6 done", async () => {
    const actor = { accountId: obs.accountId, orgId: admin.orgId };
    h.as(actor.accountId, actor.orgId);
    expect(can(db(), actor, "oversight.view")).toBe(true);
    expect(db().windows).toEqual([]); // no window yet, so /ministry shows its page-level "No data yet" state
    expect(can(db(), actor, "platform.verify_orgs")).toBe(false); // /admin/verifications shows "No access"
    expect(navFor(db(), actor).flatMap((g) => g.items.map((i) => i.href))).toEqual(expect.arrayContaining(["/ministry", "/windows"]));
    expect(navFor(db(), actor).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/admin/verifications");
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0003", decision: "reject", note: "no" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("confirmRoleGrant", { membershipId: staff.authorityMembership, role: "range_authority", decision: "refuse", note: "no" })).rejects.toMatchObject({ code: "forbidden" });
    // the registrants themselves have no way to verify either
    asFirmAdmin();
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0003", decision: "verify", note: "self" })).rejects.toMatchObject({ code: "forbidden" });
    asOwner();
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0002", decision: "verify", note: "self" })).rejects.toMatchObject({ code: "forbidden" });

    // the guide is readable signed out and shows stages 1 to 6 done; stages 7 to 12 are filled in by M3-11 and M4-12
    h.as(null);
    const stages = guideStages(db());
    expect(stages.slice(0, 6).map((s) => s.state)).toEqual(Array(6).fill("done"));
    expect(stages.slice(6).map((s) => s.state)).toEqual(Array(6).fill("not_yet"));
    await checkInvariants();
  });
});

// ===== STEPS 13 TO 31 GO BELOW THIS LINE (M3-11 adds 13 to 20, M4-12 adds 21 to 31). Use the module-level variables above
// (owner, staff, firmAdmin, docs, largeFile) and the helpers asAdminOne/asAdminTwo/asOwner/asFirmAdmin. =====

describe("T-092 steps 1 to 4: the sealing key as the admin overview reads it (real route handler)", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    __resetKeysForTests();
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("SEAL_KEY_REGISTRY", "");
  });
  afterEach(() => { vi.unstubAllEnvs(); __resetKeysForTests(); });

  it("reports the development key until a real SEAL_SECRET is set", async () => {
    vi.stubEnv("SEAL_SECRET", "");
    const dev = await (await keyGET()).json();
    expect(dev.algorithm).toBe("Ed25519");
    expect(sealKeyNotice(dev)).toMatchObject({ tone: "warn", title: "Development key" });

    __resetKeysForTests();
    vi.stubEnv("SEAL_SECRET", "a-real-secret-that-is-longer-than-thirty-two-characters");
    const real = await (await keyGET()).json();
    expect(real.sealingEnabled).toBe(true);
    expect(sealKeyNotice(real)).toMatchObject({ tone: "ok" });
  });
});
