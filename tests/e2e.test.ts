// T-092 (docs/plan.md section 8) through the real dispatcher on fake-indexeddb and the real route handlers. Names are what the
// tester types; none exist in code. Steps 1 to 12 (M1-16, M2-16), 13 to 20 (M3-11) and 21 to 31 (M4-12) run in order on one database.
// Step 3 is split: the first block asserts the empty platform layer step 3 starts from, and the M2 block publishes the line.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as allocatePOST } from "@/app/api/v1/allocate/route";
import { GET as keyGET } from "@/app/api/v1/key/route";
import { POST as sealPOST } from "@/app/api/v1/seal/route";
import { POST as verifyPOST } from "@/app/api/v1/verify/route";
import { createBackup, importBackup } from "@/lib/client/backup";
import { getBytes, putBytes } from "@/lib/client/blobs";
import { buildDefinitionBlob } from "@/lib/client/definition";
import { openFileLogged } from "@/lib/client/files";
import { __resetLoaderForTests, idbStorage } from "@/lib/client/idb";
import { istDate } from "@/lib/core/dates";
import { quarterLabel } from "@/lib/core/quarter";
import { groupByStage, splitByApplicability } from "@/lib/core/checklist";
import { fact, type ConditionFacts } from "@/lib/core/condition";
import { rulings } from "@/lib/core/eligibility";
import { verifyPasscode } from "@/lib/core/passcode";
import { searchFacilities } from "@/lib/core/search";
import { canonicalString, recordDigest, type Seal } from "@/lib/core/seal";
import { sha256Hex } from "@/lib/core/sha256";
import { buildSealedRecordFile, parseSealedRecordFile, sealedFileName, verdictCopy } from "@/lib/core/verdict";
import { COMMANDS } from "@/lib/domain/commands";
import type { LogFileAccessInput } from "@/lib/domain/commands/access";
import type { LineDraftInput } from "@/lib/domain/commands/checklist";
import { CHANGED_WHILE_SEALING_MESSAGE, SEALED_MESSAGE } from "@/lib/domain/commands/records";
import { DUPLICATE_REQUEST_MESSAGE } from "@/lib/domain/commands/slots";
import { activeRoles, can } from "@/lib/domain/permissions";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { buyerDashboard, filterBuyerRows, passportPage } from "@/lib/domain/views/passport";
import { clientDb } from "@/lib/server/backend";
import { accessLogView } from "@/lib/domain/views/accessLog";
import { sealKeyNotice } from "@/lib/domain/views/admin";
import { allocationRun, priorityLinesFor, recheck, ruleInput } from "@/lib/domain/views/allocation";
import { applicationView, displayStatus } from "@/lib/domain/views/application";
import { auditPage, visibleAudit } from "@/lib/domain/views/audit";
import { definitionFileName, exportDefinition, mergedPublished, previewMerge, publishedVersions } from "@/lib/domain/views/checklist";
import { directoryEntries, facilityPage, verifiedFacilities } from "@/lib/domain/views/directory";
import { facilityOverview } from "@/lib/domain/views/facility";
import { firmOverview } from "@/lib/domain/views/firm";
import { guideStages } from "@/lib/domain/views/guide";
import { applicationInbox } from "@/lib/domain/views/inbox";
import { OWN_INITIATIVE, ministryAggregates, runStats } from "@/lib/domain/views/ministry";
import { navFor } from "@/lib/domain/views/nav";
import { queueView } from "@/lib/domain/views/queue";
import { buildCanonical, recordPage } from "@/lib/domain/views/records";
import { verificationSummary } from "@/lib/domain/views/registration";
import { requestThreadView } from "@/lib/domain/views/requestThread";
import { ruleInForce } from "@/lib/domain/views/rule";
import { visibleSealedRecords } from "@/lib/domain/views/sealedRecords";
import { landingMode, resolveSession, signInGroups } from "@/lib/domain/views/session";
import { windowPage } from "@/lib/domain/views/windows";
import { blockerLinks } from "@/lib/domain/views/workspace";
import { verifyWithServer } from "@/lib/client/verifyClient";
import { __resetKeysForTests } from "@/lib/server/keys";
import { addStaff, chooseOwnPasscode, facilityInput, fileInput, firmInput, newHarness, openAnotherTab, quickHash, uniqueDbName } from "./helpers";

const h = newHarness(COMMANDS);
const db = (): Db => h.state()!.db;

/** After every step: the document survives a JSON round trip unchanged, validates, and is what IndexedDB holds. */
async function checkInvariants(): Promise<void> {
  // strict: a field that is undefined (or a Date, Map, class instance) survives IndexedDB but not JSON, so it must fail here
  expect(JSON.parse(JSON.stringify(db()))).toStrictEqual(db());
  expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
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

    // the guide is readable signed out: stages 1 to 6 are done, stage 7 (an application) is next and the rest wait
    h.as(null);
    const stages = guideStages(db());
    expect(stages.slice(0, 6).map((s) => s.state)).toEqual(Array(6).fill("done"));
    expect(stages.slice(6).map((s) => s.state)).toEqual(["next", ...Array(5).fill("not_yet")]);
    await checkInvariants();
  });
});

// ============================================================================================================================
// Steps 13 to 20 (M3-11): application, requests, approval.
// ============================================================================================================================
const REQUEST_DUE = "2026-11-10"; // seven days after the fixed test clock
let beta = { accountId: "", firmId: "" };                            // Firm Admin B, Beta Systems (ORG-0004)
const asStaff = (accountId: string) => h.as(accountId, owner.facilityId);
const firmWho = () => ({ accountId: firmAdmin.accountId, orgId: firmAdmin.firmId });
const staffWho = (accountId: string) => ({ accountId, orgId: owner.facilityId });

/** A person created by someone else signs in for the first time and has to choose a passcode (steps 15, 16, 21, 26). */
async function firstSignIn(accountId: string, orgId: string): Promise<void> {
  h.as(null);
  expect(await h.dispatch("recordSignIn", { accountId, orgId })).toEqual({ mustChangePasscode: true });
  await chooseOwnPasscode(h, accountId, orgId);
}

/** Opens a stored file the way the pages do: the check and the access event happen before the tab opens. */
async function openAs(file: { sha256: string; name: string; mime: string }, context: LogFileAccessInput["context"]) {
  const bytes = new TextEncoder().encode("%PDF-1.7 prototype file").buffer as ArrayBuffer;
  const tab = { closed: false, close() { this.closed = true; }, location: { href: "" } };
  return openFileLogged(file, context, (i) => h.dispatch("logFileAccess", i),
    { open: () => tab, getBytes: async () => bytes, download: () => undefined, createObjectURL: () => "blob:file", revokeLater: () => undefined });
}

describe("T-092 steps 13 to 20: application, requests and approval", () => {
  it("step 13: Firm Admin A finds Proof Range A by searching 'static', reads its page, and starts an application", async () => {
    asFirmAdmin();
    const hits = searchFacilities(directoryEntries(db()), "static");
    expect(hits.map((f) => f.name)).toEqual(["Proof Range A"]);
    const page = facilityPage(db(), firmWho(), "ORG-0002");
    expect(page).toMatchObject({ status: "ok", preview: false, canStartApplication: true, facility: { name: "Proof Range A", tests: [{ id: "TST-0001", name: "Static firing", signoffs: ["Range officer", "Safety officer", "Firm representative"] }] } });
    const facility = page.status === "ok" ? page.facility : null;
    const shown = rulings({ facilityKind: "proof_range", facilityName: "Proof Range A", checklistVersion: publishedVersions(db(), "ORG-0002").facility, funded: true, testsKnown: true, excludedItems: facility?.excludedItems ?? "" });
    expect(shown.map((r) => r.id)).toEqual(expect.arrayContaining(["charges", "slot", "capability"]));
    expect(shown.find((r) => r.id === "slot")!.outcome).toBe("yes");
    expect(shown.every((r) => !!r.source)).toBe(true);

    const r = await h.dispatch("createDraft", { facilityId: "ORG-0002", productId: "PRD-0001", testIds: ["TST-0001"], schemeLinkId: "SCH-0001", energeticItem: true });
    expect(r).toEqual({ applicationId: "APP-0001" });
    expect(db().applications[0]).toMatchObject({ id: "APP-0001", status: "draft", firmId: "ORG-0003", facilityId: "ORG-0002", openedStages: ["apply"] });
    // the draft is the firm's alone: the audit entry carries the firm scope only, and the facility's own audit view has none of it
    const drafted = db().audit.at(-1)!;
    expect(drafted).toMatchObject({ action: "application.drafted", scope: { firmId: "ORG-0003" } });
    expect(drafted.scope.facilityId).toBeUndefined();
    expect(visibleAudit(db(), staffWho(owner.accountId)).map((e) => e.action)).not.toContain("application.drafted");
    await checkInvariants();
  });

  it("step 14: the workspace lists P-1, F-1 and F-2 as needed now and F-3 later; the submit bar lists what is missing; submit binds platform v1 and facility v1", async () => {
    asFirmAdmin();
    const view = () => applicationView(db(), firmWho(), "APP-0001")!;
    expect(view().lines.neededNow.map((s) => [s.line.mergedKey, s.line.sourceLabel])).toEqual([
      ["platform:P-1", "Platform default"], ["facility:F-1", "Proof Range A"], ["facility:F-2", "Proof Range A"]
    ]);
    expect(view().lines.later.flatMap((s) => s.lines.map((l) => l.line.mergedKey))).toEqual(["facility:F-3"]);
    expect(blockerLinks(view()).map((b) => b.label)).toEqual(expect.arrayContaining(["Trial plan", "Sanction letter"]));
    await expect(h.dispatch("submitApplication", { applicationId: "APP-0001" })).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("still needed") });

    await h.dispatch("respondToLine", { applicationId: "APP-0001", mergedKey: "platform:P-1", declaration: true });
    await h.dispatch("respondToLine", { applicationId: "APP-0001", mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("trial-plan.pdf", "trial plan bytes") }] });
    await h.dispatch("respondToLine", { applicationId: "APP-0001", mergedKey: "facility:F-2", addFiles: [{ fromDocId: docs.sanction }] });
    expect(view().blockers).toEqual([]);
    await h.dispatch("submitApplication", { applicationId: "APP-0001" });

    const app = db().applications[0];
    expect(app).toMatchObject({ status: "submitted", bound: { versions: { platform: 1, owner: 0, facility: 1 } }, firmSnapshot: { name: "Alpha Defence Pvt Ltd" }, productSnapshot: { name: "Rocket motor demonstrator" } });
    expect(app.responses["facility:F-2"].files[0]).toMatchObject({ fromDocId: docs.sanction, file: { name: "sanction-letter.pdf" } });
    expect(db().audit.at(-1)).toMatchObject({ action: "application.submitted", scope: { firmId: "ORG-0003", facilityId: "ORG-0002", applicationId: "APP-0001" } });
    // the second product never reaches the facility
    expect(JSON.stringify(app.productSnapshot)).not.toContain("Ground sensor");
    await checkInvariants();
  });

  it("step 15: Safety One signs in for the first time, sees APP-0001 as new, and asks for the propellant MSDS (safety officers only)", async () => {
    await firstSignIn(staff.safety, owner.facilityId);
    const inbox = applicationInbox(db(), staffWho(staff.safety))!;
    expect(inbox.rows.map((r) => [r.id, r.status])).toEqual([["APP-0001", "submitted"]]);

    const r = await h.dispatch("raiseRequest", { applicationId: "APP-0001", what: "MSDS for the propellant", why: "Range safety review", dueDate: REQUEST_DUE, responseType: "file", required: true, visibleToRoles: ["safety_officer"] });
    expect(r).toEqual({ requestId: "REQ-0001" });
    expect(db().applications[0].status).toBe("under_review");
    expect(db().docRequests[0]).toMatchObject({ id: "REQ-0001", status: "open", required: true, visibleToRoles: ["safety_officer"], raisedBy: { name: "Safety One" } });
    expect(db().audit.at(-1)).toMatchObject({ action: "request.raised", actor: { name: "Safety One" }, scope: { applicationId: "APP-0001" } });
    await checkInvariants();
  });

  it("step 16: Operator One asks for the item's mass; both requests are open and the firm sees 'Action needed'", async () => {
    await firstSignIn(staff.operator, owner.facilityId);
    const r = await h.dispatch("raiseRequest", { applicationId: "APP-0001", what: "Confirm the item's mass in kg", why: "For the load calculation", dueDate: REQUEST_DUE, responseType: "text", required: false });
    expect(r).toEqual({ requestId: "REQ-0002" });
    expect(db().docRequests.map((q) => [q.id, q.status])).toEqual([["REQ-0001", "open"], ["REQ-0002", "open"]]);
    asFirmAdmin();
    expect(displayStatus(db(), db().applications[0])).toBe("awaiting_firm");
    expect(firmOverview(db(), firmWho(), "2026-11-03")!.waiting).toEqual([{ key: "open-requests", label: "Requests from facilities to answer", count: 2, href: "/applications" }]);
    expect(applicationInbox(db(), firmWho())!.rows[0]).toMatchObject({ id: "APP-0001", status: "awaiting_firm", openRequests: 2 });
    expect(guideStages(db())[7]).toMatchObject({ state: "next", actor: "Firm admin Firm Admin A of Alpha Defence Pvt Ltd" });
    await checkInvariants();
  });

  it("step 17: Firm Admin A answers REQ-0001 with an MSDS file", async () => {
    asFirmAdmin();
    await h.dispatch("respondToRequest", { requestId: "REQ-0001", files: [{ file: await fileInput("msds.pdf", "msds bytes") }] });
    expect(db().docRequests[0]).toMatchObject({ status: "supplied" });
    expect(db().docRequests[0].thread.map((m) => m.kind)).toEqual(["raise", "response"]);
    expect(db().audit.at(-1)).toMatchObject({ action: "request.responded", actor: { name: "Firm Admin A" } });
    // Safety One, who raised it, now has a reply to check; the operator does not (the reply is for safety officers only)
    expect(facilityOverview(db(), staffWho(staff.safety))!.waiting.map((w) => w.key)).toContain("replies");
    const operatorSees = requestThreadView(db(), staffWho(staff.operator), "APP-0001", "REQ-0001", "2026-11-03")!;
    expect(operatorSees.messages.find((m) => m.kind === "response")).toMatchObject({ restricted: true, files: [], text: "" });
    expect(operatorSees.restrictedReason).toBe("Restricted to: Safety officer");
    await checkInvariants();
  });

  it("step 18: Safety One opens the MSDS file; the open is logged as ACX-0002 with the role and what the file is", async () => {
    const file = db().docRequests[0].thread[1].files[0].file;
    // the operator cannot open it: nothing is logged for the refusal
    asStaff(staff.operator);
    const refused = await openAs(file, { kind: "document_request", id: "REQ-0001" });
    expect(refused.status).not.toBe("opened");
    expect(db().accessLog).toHaveLength(1);

    asStaff(staff.safety);
    const r = await openAs(file, { kind: "document_request", id: "REQ-0001" });
    expect(r.status).toBe("opened");
    expect(db().accessLog.at(-1)).toMatchObject({ id: "ACX-0002", viewerKind: "facility_staff", firmId: "ORG-0003", viewer: { name: "Safety One", roles: ["safety_officer"] }, file: { name: "msds.pdf" }, context: { kind: "document_request", id: "REQ-0001" }, action: "open" });
    await checkInvariants();
  });

  it("step 19: Operator One skips REQ-0002 with a reason and approves APP-0001, which opens the before-trial lines", async () => {
    asStaff(staff.operator);
    await h.dispatch("waiveRequest", { requestId: "REQ-0002", reason: "Mass is in the trial plan" });
    expect(db().docRequests[1]).toMatchObject({ status: "waived" });
    // the member of the applicant firm cannot decide; the facility's operator can
    await h.dispatch("approveApplication", { applicationId: "APP-0001" });
    expect(db().applications[0]).toMatchObject({ status: "approved", openedStages: expect.arrayContaining(["apply", "after_approval", "before_trial"]), decision: { kind: "approved", by: { name: "Operator One" } } });
    expect(db().audit.slice(-2).map((e) => e.action)).toEqual(["request.waived", "application.approved"]);
    expect(guideStages(db()).slice(6, 9).map((s) => s.state)).toEqual(["done", "done", "done"]);
    await checkInvariants();
  });

  it("step 20: Firm Admin A now needs F-3 and uploads the MSDS again for it; the access log names Admin Two and Safety One; the second product never reaches the facility", async () => {
    asFirmAdmin();
    const view = () => applicationView(db(), firmWho(), "APP-0001")!;
    expect(view().lines.neededNow.map((s) => s.line.mergedKey)).toContain("facility:F-3");
    // the step 17 file is a request reply, not a profile document: F-3 stays unanswered until it is uploaded here
    expect(view().lines.neededNow.find((s) => s.line.mergedKey === "facility:F-3")!.status).toBe("missing");
    await h.dispatch("respondToLine", { applicationId: "APP-0001", mergedKey: "facility:F-3", addFiles: [{ file: await fileInput("msds-f3.pdf", "msds bytes for f3") }] });
    expect(view().lines.neededNow.find((s) => s.line.mergedKey === "facility:F-3")!.status).toBe("satisfied");

    const log = accessLogView(db(), firmWho())!;
    expect(log.total).toBe(2);
    const rows = log.days.flatMap((d) => d.rows);
    expect(rows.map((r) => [r.who, r.roles, r.file])).toEqual(expect.arrayContaining([["Admin Two", "Platform admin", "pan-copy.pdf"], ["Safety One", "Safety officer", "msds.pdf"]]));
    // Firm Admin A's own opening of its own file is never logged
    expect(db().accessLog.every((e) => e.firmId === "ORG-0003")).toBe(true);
    expect(JSON.stringify(visibleAudit(db(), staffWho(staff.operator)))).not.toContain("Ground sensor");
    await checkInvariants();
  });
});

// ============================================================================================================================
// Steps 21 to 31 (M4-12): window, queue privacy, allocation, record, seal, verify, oversight, backup.
// Sealing, verifying and allocating go through the real route handlers, with a real (non-development) SEAL_SECRET.
// ============================================================================================================================
const post = (path: string, body: unknown) =>
  new Request(`http://localhost/api/v1/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** The /api/v1/verify route handler standing in for fetch, as the record page and /verify call it. */
const viaVerifyRoute = (async (_url: string, init?: RequestInit) => verifyPOST(post("verify", JSON.parse(String(init!.body))))) as unknown as typeof fetch;
const WINDOW_INPUT = { startDate: "2027-01-12", dayCount: 3, dayHours: 8, closesOn: "2027-01-05" };
const QUARTER = "Q4 FY2026-27";
let sealedText = "";                                                   // the downloaded sealed-record file of step 28

/** Runs the allocation as the Allocation tab does: the inputs come from the stored data, the command stores the run. */
async function runAllocation(windowId: string): Promise<number> {
  const run = allocationRun(db(), db().windows.find((w) => w.id === windowId)!)!;
  const r = await h.dispatch("addProposal", { windowId, inputs: run.inputs, excluded: run.excluded });
  return r.proposalNo;
}

describe("T-092 steps 21 to 31: window, allocation, record, seal, verify, oversight, backup", () => {
  beforeAll(() => {
    vi.unstubAllEnvs();
    __resetKeysForTests();
    vi.stubEnv("SEAL_SECRET", "end-to-end-secret-that-is-longer-than-thirty-two-characters");
    vi.stubEnv("SEAL_KEY_VALID_FROM", "2020-01-01T00:00:00Z");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("SEAL_KEY_REGISTRY", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterAll(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); __resetKeysForTests(); });

  it("step 21: Authority One raises the funded weight to 35 (rule v2), creates a three-day window in the next quarter and opens it", async () => {
    await firstSignIn(staff.authority, owner.facilityId);
    const before = ruleInForce(db(), "ORG-0002")!;
    expect(before).toMatchObject({ version: 1, weights: { funded: 20 }, note: "AstraTest defaults, not SOP" });
    const saved = await h.dispatch("saveRuleVersion", { weights: { ...before.weights, funded: 35 }, perFirmCap: before.perFirmCap, batching: before.batching, note: "Funded projects first" });
    expect(saved).toEqual({ version: 2 });
    expect(ruleInForce(db(), "ORG-0002")).toMatchObject({ version: 2, weights: { funded: 35 } });

    const w = await h.dispatch("createWindow", WINDOW_INPUT);
    expect(w).toEqual({ windowId: "WIN-0001" });
    await h.dispatch("openWindow", { windowId: "WIN-0001" });
    expect(db().windows[0]).toMatchObject({ id: "WIN-0001", quarter: QUARTER, days: ["2027-01-12", "2027-01-13", "2027-01-14"], dayHours: 8, status: "open" });
    expect(db().audit.filter((e) => ["rule.versioned", "window.created", "window.opened"].includes(e.action)).map((e) => e.action)).toEqual(["rule.versioned", "window.created", "window.opened"]);
    await checkInvariants();
  });

  it("step 22: Firm Admin A sees 'Rule v2' on the window and asks for a slot with the milestone schedule; a second request for the same test is refused", async () => {
    asFirmAdmin();
    const page = windowPage(db(), firmWho(), "WIN-0001", "2026-11-03")!;
    expect(page).toMatchObject({ viewer: "firm", ruleVersion: 2 });
    const r = await h.dispatch("requestSlot", { windowId: "WIN-0001", applicationId: "APP-0001", testId: "TST-0001", calibre: "122 mm", milestone: { evidence: { fromDocId: docs.milestone } } });
    expect(r).toEqual({ requestId: "SLR-0001" });
    expect(db().slotRequests[0]).toMatchObject({ firmId: "ORG-0003", calibre: "122 mm", milestone: { claimed: true, status: "pending", evidence: { fromDocId: "DOC-0004" } } });
    await expect(h.dispatch("requestSlot", { windowId: "WIN-0001", applicationId: "APP-0001", testId: "TST-0001", calibre: "122 mm" })).rejects.toMatchObject({ code: "conflict", message: DUPLICATE_REQUEST_MESSAGE });
    const lines = priorityLinesFor(db(), "APP-0001", db().windows[0], ruleInForce(db(), "ORG-0002")!, true).map((l) => l.text).join(" | ");
    expect(lines).toContain("Milestone: pending review, 0 points until accepted (40 if accepted)");
    expect(lines).toContain("First time at this facility: yes (+10)");
    expect(lines).toContain("Funded scheme: iDEX (+35)");
    expect(db().audit.at(-1)).toMatchObject({ action: "slot.requested", actor: { name: "Firm Admin A" } });
    await checkInvariants();
  });

  it("step 23: Beta Systems applies and asks for a slot; Alpha sees Beta as a pseudonym, the range authority sees both names, and Alpha's audit has no Beta entry", async () => {
    // Beta registers in a new tab, Admin Two verifies, Beta adds a product and applies on its own initiative (no sanction line)
    h.as(null);
    beta = await h.dispatch("registerFirm", await firmInput({ name: "Beta Systems", email: "firmb@example.test" }));
    expect(beta).toEqual({ accountId: "ACC-0010", firmId: "ORG-0004" });
    asAdminTwo();
    await h.dispatch("decideVerification", { orgId: beta.firmId, decision: "verify", note: "Registration documents checked by a person; no registry lookup" });
    h.as(beta.accountId, beta.firmId);
    const product = await h.dispatch("saveProduct", { name: "Rocket body", category: "Rocket", energetic: false });
    const draft = await h.dispatch("createDraft", { facilityId: "ORG-0002", productId: product.productId, testIds: ["TST-0001"], schemeLinkId: null, energeticItem: false });
    expect(draft).toEqual({ applicationId: "APP-0002" });
    await h.dispatch("respondToLine", { applicationId: "APP-0002", mergedKey: "platform:P-1", declaration: true });
    await h.dispatch("respondToLine", { applicationId: "APP-0002", mergedKey: "facility:F-1", addFiles: [{ file: await fileInput("beta-trial-plan.pdf", "beta trial plan") }] });
    await h.dispatch("submitApplication", { applicationId: "APP-0002" });
    asStaff(staff.operator);
    await h.dispatch("approveApplication", { applicationId: "APP-0002" });
    h.as(beta.accountId, beta.firmId);
    expect(await h.dispatch("requestSlot", { windowId: "WIN-0001", applicationId: "APP-0002", testId: "TST-0001", calibre: "122 mm" })).toEqual({ requestId: "SLR-0002" });

    // Alpha's view of the queue
    const alpha = queueView(db(), firmWho(), "WIN-0001")!;
    expect(alpha).toMatchObject({ mode: "provisional", pseudonymised: true });
    const own = alpha.rows.find((r) => r.own)!;
    const other = alpha.rows.find((r) => !r.own)!;
    expect(own).toMatchObject({ who: "You", what: "Rocket motor demonstrator · Static firing · 122 mm" });
    expect(other).toMatchObject({ who: "Firm 2", what: "rocket · 122 mm" });
    expect(other.requestId).toBeUndefined();
    expect(other.priority.total).toBeGreaterThan(0);
    expect(own.priority.total).toBeGreaterThan(other.priority.total);
    expect(JSON.stringify(alpha)).not.toContain("Beta");
    expect(JSON.stringify(alpha)).not.toContain("Rocket body");
    // Beta's view mirrors it
    const betaView = queueView(db(), { accountId: beta.accountId, orgId: beta.firmId }, "WIN-0001")!;
    expect(betaView.rows.find((r) => !r.own)).toMatchObject({ who: "Firm 1" });
    expect(JSON.stringify(betaView)).not.toContain("Alpha");
    // Authority One sees both names
    const staffView = queueView(db(), staffWho(staff.authority), "WIN-0001")!;
    expect(staffView.rows.map((r) => r.who).sort()).toEqual(["Alpha Defence Pvt Ltd", "Beta Systems"]);
    // Alpha's audit has no Beta entry
    const betaEntries = db().audit.filter((e) => e.scope.firmId === beta.firmId);
    expect(betaEntries.length).toBeGreaterThan(0);
    const alphaIds = new Set(visibleAudit(db(), firmWho()).map((e) => e.seq));
    expect(betaEntries.some((e) => alphaIds.has(e.seq))).toBe(false);
    expect(JSON.stringify(visibleAudit(db(), firmWho()))).not.toContain("Beta");
    await checkInvariants();
  });

  it("step 24: Authority One reviews the milestone, closes the window, runs the allocation (route handler agrees), bumps and reinstates SLR-0002, re-checks and publishes", async () => {
    // opening the evidence is logged (ACX-0003), then the milestone is accepted
    asStaff(staff.authority);
    const evidence = db().slotRequests[0].milestone.evidence!.file;
    expect((await openAs(evidence, { kind: "slot_milestone", id: "SLR-0001" })).status).toBe("opened");
    expect(db().accessLog.at(-1)).toMatchObject({ id: "ACX-0003", viewer: { name: "Authority One" }, context: { kind: "slot_milestone", id: "SLR-0001" } });
    await h.dispatch("reviewMilestone", { requestId: "SLR-0001", accept: true });
    await h.dispatch("closeWindow", { windowId: "WIN-0001" });

    // run 1; the route handler computes the same schedule from the same inputs
    expect(await runAllocation("WIN-0001")).toBe(1);
    const run1 = db().windows[0].proposals[0];
    expect(run1).toMatchObject({ no: 1, ruleVersion: 2, excluded: [] });
    expect(run1.result.placements.map((p) => [p.requestId, p.day])).toEqual([["SLR-0001", 0], ["SLR-0002", 0]]);
    const viaRoute = await allocatePOST(post("allocate", { window: { days: db().windows[0].days, dayHours: 8 }, requests: run1.inputs, rule: ruleInput(ruleInForce(db(), "ORG-0002")!), asOf: run1.asOf, excluded: run1.excluded }));
    expect(viaRoute.status).toBe(200);
    expect(await viaRoute.json()).toStrictEqual(JSON.parse(JSON.stringify(run1.result)));
    expect(runStats(run1).setupHoursSaved).toBe(2);

    // bump SLR-0002, re-run: still bumped and in the history
    await h.dispatch("bump", { requestId: "SLR-0002", reason: "Service trial needs day 1" });
    expect(await runAllocation("WIN-0001")).toBe(2);
    expect(db().windows[0].proposals[1].excluded).toEqual(["SLR-0002"]);
    expect(db().windows[0].proposals[1].result.placements.map((p) => p.requestId)).toEqual(["SLR-0001"]);
    expect(db().windows[0].bumps).toMatchObject([{ seq: 1, requestId: "SLR-0002", action: "bump", reason: "Service trial needs day 1", by: { name: "Authority One" } }]);
    // a reinstatement needs a reason, and a run older than it cannot be published
    await expect(h.dispatch("reinstate", { requestId: "SLR-0002", reason: "" })).rejects.toMatchObject({ code: "invalid" });
    await h.dispatch("reinstate", { requestId: "SLR-0002", reason: "Day 1 stays free for both" });
    await expect(h.dispatch("publishWindow", { windowId: "WIN-0001" })).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("Out of date") });
    expect(await runAllocation("WIN-0001")).toBe(3);
    expect(db().windows[0].bumps.map((b) => [b.seq, b.action])).toEqual([[1, "bump"], [2, "reinstate"]]);
    expect(db().windows[0].proposals.map((p) => [p.no, p.ruleVersion])).toEqual([[1, 2], [2, 2], [3, 2]]);
    await h.dispatch("publishWindow", { windowId: "WIN-0001" });
    expect(db().windows[0]).toMatchObject({ status: "published", publishedProposalNo: 3, publishedBy: { name: "Authority One" } });
    // after publishing, nothing changes the window
    await expect(h.dispatch("closeWindow", { windowId: "WIN-0001" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(h.dispatch("bump", { requestId: "SLR-0001", reason: "Too late to change" })).rejects.toMatchObject({ code: "not_allowed_in_state" });

    const check = recheck(db(), db().windows[0], db().windows[0].proposals[2]);
    expect(check).toMatchObject({ matches: true, ruleVersion: 2, message: "Matches the published rule v2" });
    expect(guideStages(db())[9]).toMatchObject({ state: "done", actor: "Range authority Authority One of Proof Range A" });
    expect(guideStages(db())[10]).toMatchObject({ state: "next", actor: "Operator One, Range Officer One or Owner One of Proof Range A" });
    expect(db().audit.filter((e) => e.scope.windowId === "WIN-0001").map((e) => e.action)).toEqual([
      "window.created", "window.opened", "slot.requested", "slot.requested", "slot.milestone_reviewed", "window.closed", "allocation.proposed",
      "allocation.bumped", "allocation.proposed", "allocation.reinstated", "allocation.proposed", "window.published"
    ]);
    await checkInvariants();
  });

  it("step 25: Firm Admin A reads the confirmation on the window page", () => {
    asFirmAdmin();
    const queue = queueView(db(), firmWho(), "WIN-0001")!;
    expect(queue.mode).toBe("final");
    expect(queue.confirmations).toHaveLength(1);
    expect(queue.confirmations[0].text).toMatch(/^Confirmed on 12 Jan 2027: Static firing, batch A\. /);
    expect(queue.rows.find((r) => r.own)).toMatchObject({ who: "You", status: "Day 1 (12 Jan 2027) · batch A" });
    expect(queue.rows.find((r) => !r.own)).toMatchObject({ who: "Firm 2", status: "Day 1 (12 Jan 2027) · batch A" });
  });

  it("step 26: Range Officer One opens the record from the placement, adds files, enters the result and signs; Firm Admin A adds a file; there is no 'Sign as Safety officer' for this account", async () => {
    await firstSignIn(staff.rangeOfficer, owner.facilityId);
    const ro = staffWho(staff.rangeOfficer);
    // a record needs the before-trial lines to be answered, which step 20 did
    const r = await h.dispatch("createRecord", { applicationId: "APP-0001", testId: "TST-0001", slotRequestId: "SLR-0001" });
    expect(r).toEqual({ recordId: "REC-0001" });
    expect(db().records[0]).toMatchObject({ id: "REC-0001", date: "2027-01-12", windowId: "WIN-0001", requiredSignoffs: ["range_officer", "safety_officer", "firm_representative"], names: { firm: "Alpha Defence Pvt Ltd", facility: "Proof Range A", product: "Rocket motor demonstrator", test: "Static firing" } });
    expect(db().applications[0].openedStages).toContain("after_trial");

    await h.dispatch("addRecordFiles", { recordId: "REC-0001", files: [{ file: await fileInput("thrust-curve.csv", "thrust curve data", { mime: "text/csv" }), kind: "Instrument data" }] });
    await h.dispatch("addRecordFiles", { recordId: "REC-0001", files: [{ file: await fileInput("burn-photo.png", "burn photo", { mime: "image/png" }), kind: "Photo" }] });
    asFirmAdmin();
    await h.dispatch("addRecordFiles", { recordId: "REC-0001", files: [{ file: await fileInput("firm-notes.pdf", "firm notes"), kind: "Report" }] });
    expect(db().records[0].files.map((f) => [f.file.name, f.side])).toEqual([["thrust-curve.csv", "facility"], ["burn-photo.png", "facility"], ["firm-notes.pdf", "firm"]]);

    h.as(ro.accountId, ro.orgId);
    await h.dispatch("enterResult", { recordId: "REC-0001", outcome: "passed", remarks: "Full burn, thrust curve recorded" });
    const page = () => recordPage(db(), ro, "REC-0001", "2026-11-03")!;
    expect(page().dateInFuture).toBe(true); // "Trial date 12 Jan 2027 is in the future."
    expect(page().signoffs.map((s) => [s.role, s.canSign])).toEqual([["range_officer", true], ["safety_officer", false], ["firm_representative", false]]);
    await expect(h.dispatch("signRecord", { recordId: "REC-0001", role: "safety_officer" })).rejects.toMatchObject({ code: "forbidden" });
    await h.dispatch("signRecord", { recordId: "REC-0001", role: "range_officer" });
    expect(db().records[0].signoffs).toMatchObject([{ role: "range_officer", name: "Range Officer One" }]);
    expect(db().audit.filter((e) => e.target.id === "REC-0001").map((e) => e.action)).toEqual(["record.created", "record.files_added", "record.files_added", "record.files_added", "record.result_entered", "record.signed"]);
    await checkInvariants();
  });

  it("step 27: Safety One signs as safety officer and Firm Admin A as firm representative", async () => {
    asStaff(staff.safety);
    expect(facilityOverview(db(), staffWho(staff.safety))!.waiting.find((w) => w.key === "records-to-sign")).toMatchObject({ count: 1, href: "/records" });
    await h.dispatch("signRecord", { recordId: "REC-0001", role: "safety_officer" });
    asFirmAdmin();
    expect(firmOverview(db(), firmWho(), "2026-11-03")!.waiting).toEqual([{ key: "records-to-sign", label: "Trial records waiting for your signature", count: 1, href: "/records" }]);
    await h.dispatch("signRecord", { recordId: "REC-0001", role: "firm_representative" });
    expect(db().records[0].signoffs.map((s) => [s.role, s.name])).toEqual([["range_officer", "Range Officer One"], ["safety_officer", "Safety One"], ["firm_representative", "Firm Admin A"]]);
    expect(firmOverview(db(), firmWho(), "2026-11-03")!.waiting).toEqual([]);
    expect(recordPage(db(), staffWho(staff.operator), "REC-0001", "2026-11-03")).toMatchObject({ readyToSeal: true, canSeal: true });
    expect(guideStages(db())[10]).toMatchObject({ state: "next", detail: "REC-0001 is ready to seal.", link: { href: "/records/REC-0001" } });
    await checkInvariants();
  });

  it("step 28: Operator One seals through the sealing route; verification says Valid and a tampered copy says Tampered; the application is completed", async () => {
    asStaff(staff.operator);
    const canonical = buildCanonical(db().records[0], db().meta.instanceId);
    // a canonical string that is not the stored record's (it changed while it was being sealed) is refused and nothing is sealed
    const res = await sealPOST(post("seal", { record: canonical }));
    expect(res.status).toBe(200);
    const seal = (await res.json()) as Seal;
    expect(seal).toMatchObject({ alg: "Ed25519", payloadVersion: 2, instanceId: db().meta.instanceId, dev: false });
    expect(seal.digest).toBe(await recordDigest(canonical));
    await expect(h.dispatch("sealRecord", { recordId: "REC-0001", canonical: canonicalString({ ...canonical, date: "2027-01-13" }), seal })).rejects.toMatchObject({ code: "conflict", message: CHANGED_WHILE_SEALING_MESSAGE });
    expect(db().records[0].seal).toBeUndefined();
    await h.dispatch("sealRecord", { recordId: "REC-0001", canonical: canonicalString(canonical), seal });
    expect(db().records[0].seal).toMatchObject({ digest: seal.digest, keyId: seal.keyId });
    expect(db().applications[0].status).toBe("completed");
    await expect(h.dispatch("addRecordFiles", { recordId: "REC-0001", files: [{ file: await fileInput("late.pdf"), kind: "Report" }] })).rejects.toMatchObject({ message: SEALED_MESSAGE });

    const verified = await verifyWithServer({ record: canonical, seal }, viaVerifyRoute);
    expect(verified).toMatchObject({ kind: "verdict", result: { status: "valid" } });
    await h.dispatch("recordVerification", { recordId: "REC-0001", status: "valid" });
    // a copy with one character of a file name changed is Tampered
    const tampered = { ...canonical, files: canonical.files.map((f, i) => (i === 0 ? { ...f, name: `x${f.name.slice(1)}` } : f)) };
    const bad = await verifyWithServer({ record: tampered, seal }, viaVerifyRoute);
    expect(bad).toMatchObject({ kind: "verdict", result: { status: "tampered" } });
    expect(verdictCopy("valid", db().meta.instanceId).word).toBe("Valid");

    sealedText = JSON.stringify(buildSealedRecordFile(canonical, seal), null, 2);
    expect(sealedFileName("REC-0001", db().meta.instanceId)).toMatch(/^REC-0001-[0-9a-f]{8}-sealed\.json$/);
    expect(db().audit.filter((e) => e.target.id === "REC-0001" || e.action === "application.completed").slice(-3).map((e) => e.action)).toEqual(["record.sealed", "application.completed", "record.verified"]);
    expect(db().records[0].verifications).toMatchObject([{ status: "valid", by: { name: "Operator One" } }]);
    await checkInvariants();
  });

  it("step 29: signed out, the downloaded file verifies as Valid with its contents shown, and a one-character edit says Tampered", async () => {
    h.as(null);
    const parsed = parseSealedRecordFile(sealedText);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const outcome = await verifyWithServer(parsed.file, viaVerifyRoute);
    expect(outcome).toMatchObject({ kind: "verdict", result: { status: "valid" } });
    expect(parsed.file.record).toMatchObject({ id: "REC-0001", names: { firm: "Alpha Defence Pvt Ltd", facility: "Proof Range A" }, result: { outcome: "passed" }, acceptanceCriterion: "Thrust curve recorded for full burn" });
    expect(parsed.file.record.signoffs.map((s) => s.role)).toEqual(["range_officer", "safety_officer", "firm_representative"]);
    expect(parsed.file.record.files).toHaveLength(3);

    const edited = JSON.parse(sealedText.replace("thrust-curve.csv", "xhrust-curve.csv"));
    const reparsed = parseSealedRecordFile(JSON.stringify(edited));
    expect(reparsed.ok).toBe(true);
    if (reparsed.ok) expect(await verifyWithServer(reparsed.file, viaVerifyRoute)).toMatchObject({ result: { status: "tampered" } });
    expect(parseSealedRecordFile("not json")).toMatchObject({ ok: false, error: "This file is damaged or is not JSON." });
    // signed in, the list on /verify offers the record to the facility and the firm and to nobody else
    expect(visibleSealedRecords(db(), staffWho(staff.safety)).map((r) => r.id)).toEqual(["REC-0001"]);
    expect(visibleSealedRecords(db(), { accountId: beta.accountId, orgId: beta.firmId })).toEqual([]);
    expect(visibleSealedRecords(db(), null)).toEqual([]);
  });

  it("step 30: Oversight One reads the quarter's figures, sees names in the window, and the guide shows all twelve stages done", async () => {
    const oversight = { accountId: obs.accountId, orgId: admin.orgId };
    h.as(oversight.accountId, oversight.orgId);
    const m = ministryAggregates(db(), QUARTER, "2026-11-03T05:00:00.000Z");
    expect(m.hasProofRange).toBe(true);
    expect(m.demand.rows).toMatchObject([{ facility: "Proof Range A", windows: 1, requests: 2, allocation: "published", placed: 2, waitlisted: 0, unmet: 0, setupHoursSaved: 2 }]);
    expect(m.slotRequestTotal).toBe(2);
    expect(m.requestsByScheme).toEqual(expect.arrayContaining([{ label: "iDEX", count: 1 }, { label: OWN_INITIATIVE, count: 1 }]));
    expect(m.requestsByFirmType.reduce((n, r) => n + r.count, 0)).toBe(2);
    expect(m.bumps.map((b) => [b.seq, b.action, b.reason, b.by, b.firm])).toEqual([
      [1, "bump", "Service trial needs day 1", "Authority One", "Beta Systems"], [2, "reinstate", "Day 1 stays free for both", "Authority One", "Beta Systems"]
    ]);
    // sealed records are counted in the quarter of the trial date (the window's day), not the day they were sealed
    expect(m.sealed).toEqual({ total: 1, byFacility: [{ label: "Proof Range A", count: 1 }] });
    const sealedIn = quarterLabel(istDate(db().records[0].seal!.signedAt));
    if (sealedIn !== QUARTER) expect(ministryAggregates(db(), sealedIn, "2026-11-03T05:00:00.000Z").sealed.total).toBe(0);
    expect(m.rangesWithoutWindow).toEqual([]);
    // applications were submitted in the current quarter (Oct to Dec), not the window's
    const current = ministryAggregates(db(), "Q3 FY2026-27", "2026-11-03T05:00:00.000Z");
    expect(current.applicationsTotal).toBe(2);
    expect(current.applicationsByStatus).toEqual(expect.arrayContaining([{ label: "Completed", count: 1 }, { label: "Approved", count: 1 }]));
    expect(current.timeToDecision.count).toBe(2);
    expect(current.afterSubmission).toMatchObject({ total: 2, applicationsSubmitted: 2, applicationsWithOne: 1, sharePercent: 50 });

    const queue = queueView(db(), oversight, "WIN-0001")!;
    expect(queue.rows.map((r) => r.who).sort()).toEqual(["Alpha Defence Pvt Ltd", "Beta Systems"]);
    h.as(null);
    const stages = guideStages(db());
    expect(stages.map((s) => s.state)).toEqual(Array(12).fill("done"));
    expect(stages[11].actor).toBe("MoD oversight Oversight One");
    await checkInvariants();
  });

  it("step 31: Admin One exports a backup; in a fresh browser it restores, the 10 MB file keeps its fingerprint and REC-0001 still verifies Valid", async () => {
    asAdminOne();
    const backup = await createBackup(h.state()!, { name: h.name });
    expect(backup.files).toBe(1); // only the 10 MB file lives in the browser's file store; the other files are descriptions
    await h.dispatch("backupExported", { files: backup.files, bytes: backup.blob.size });

    const fresh = newHarness(COMMANDS, { name: uniqueDbName() });
    const restored = await importBackup(backup.blob, { name: fresh.name, actor: null });
    const { db: loaded } = await fresh.storage.load();
    expect(validateDb(loaded, DB_VALIDATOR_OPTS)).toEqual([]);
    expect(loaded.records[0]).toStrictEqual(db().records[0]);
    expect(loaded.firmDocuments.find((d) => d.id === docs.large)!.file).toMatchObject({ sha256: largeFile.sha256, size: 10 * 1024 * 1024 });
    const back = await getBytes(largeFile.sha256, { name: fresh.name });
    expect(back).not.toBeNull();
    expect(await sha256Hex(back!)).toBe(largeFile.sha256);

    // the restored record verifies Valid against the same registry: the instance id travelled with the data
    const record = loaded.records[0];
    const canonical = buildCanonical(record, loaded.meta.instanceId);
    const verdict = await verifyPOST(post("verify", { record: canonical, seal: record.seal }));
    expect(await verdict.json()).toMatchObject({ status: "valid" });
    expect(restored.db.records).toHaveLength(1);
    // Firm Admin A can sign in on the restored copy with the passcode set at registration
    const alpha = loaded.accounts.find((a) => a.email === "firma@example.test")!;
    expect(await verifyPasscode("firm-a-passcode", alpha.passcode)).toBe(true);
    expect(guideStages(loaded).map((s) => s.state)).toEqual(Array(12).fill("done"));
  });

  it("step 32: Firm Admin A publishes REC-0001 as a Trial Passport; it is public signed out, verifies Valid, appears on the buyer dashboard, and can be withdrawn", async () => {
    const oversight = { accountId: obs.accountId, orgId: admin.orgId };
    const sealBefore = db().records[0].seal;
    expect(passportPage(db(), "REC-0001")).toBeNull();
    expect(clientDb(db(), null).records).toEqual([]);

    // only the tested firm's admin may publish
    asStaff(staff.operator);
    expect(recordPage(db(), staffWho(staff.operator), "REC-0001", "2026-11-03")!.canManagePassport).toBe(false);
    await expect(h.dispatch("publishPassport", { recordId: "REC-0001" })).rejects.toMatchObject({ code: "forbidden" });
    h.as(oversight.accountId, oversight.orgId);
    await expect(h.dispatch("publishPassport", { recordId: "REC-0001" })).rejects.toMatchObject({ code: "forbidden" });

    asFirmAdmin();
    expect(recordPage(db(), firmWho(), "REC-0001", "2026-11-03")).toMatchObject({ canManagePassport: true, passportPublishedAt: null });
    await h.dispatch("publishPassport", { recordId: "REC-0001" });
    await expect(h.dispatch("publishPassport", { recordId: "REC-0001" })).rejects.toMatchObject({ code: "conflict" });
    expect(db().records[0].seal).toStrictEqual(sealBefore);
    expect(db().audit.at(-1)).toMatchObject({ action: "record.passport_published", target: { kind: "record", id: "REC-0001" } });

    const page = passportPage(db(), "REC-0001")!;
    expect(page).toMatchObject({ firm: "Alpha Defence Pvt Ltd", facility: "Proof Range A", outcome: "passed", qaSigned: false });
    expect(page.stations.map((st) => [st.key, st.state])).toEqual([["firm", "done"], ["range", "done"], ["qa", "phase2"], ["buyer", "done"]]);

    // signed out, the projection carries the published record and nothing else, and it still verifies Valid
    const pub = clientDb(db(), null);
    expect(pub.records.map((r) => r.id)).toEqual(["REC-0001"]);
    expect(pub.records[0].verifications).toEqual([]);
    expect(pub.applications).toEqual([]);
    expect(pub.audit).toEqual([]);
    const pubPage = passportPage(pub, "REC-0001")!;
    expect(pubPage.family).toBe(page.family);
    const verdict = await verifyPOST(post("verify", { record: buildCanonical(pub.records[0], pub.meta.instanceId), seal: pub.records[0].seal }));
    expect(await verdict.json()).toMatchObject({ status: "valid" });

    // the buyer dashboard: oversight sees it, a firm does not
    const dash = buyerDashboard(db(), oversight)!;
    expect(dash.rows.map((r) => r.id)).toEqual(["REC-0001"]);
    expect(dash.totals).toMatchObject({ passports: 1, products: 1, firms: 1, facilities: 1, passed: 1, qaSigned: 0 });
    expect(filterBuyerRows(dash.rows, { q: "alpha", family: "", outcome: "", qaOnly: false })).toHaveLength(1);
    expect(filterBuyerRows(dash.rows, { q: "", family: "", outcome: "failed", qaOnly: false })).toHaveLength(0);
    expect(filterBuyerRows(dash.rows, { q: "", family: "", outcome: "", qaOnly: true })).toHaveLength(0);
    expect(buyerDashboard(db(), firmWho())).toBeNull();

    // withdrawn: gone from the public projection and the dashboard
    await h.dispatch("withdrawPassport", { recordId: "REC-0001" });
    expect(passportPage(db(), "REC-0001")).toBeNull();
    expect(clientDb(db(), null).records).toEqual([]);
    expect(buyerDashboard(db(), oversight)!.rows).toEqual([]);
    await expect(h.dispatch("withdrawPassport", { recordId: "REC-0001" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await checkInvariants();
  });
});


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
