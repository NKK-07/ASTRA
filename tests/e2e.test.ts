// T-092, steps 1 to 4 (and parts of 5, 9, 11 and 12) of docs/plan.md section 8, run through the real dispatcher on fake-indexeddb and the real route
// handlers. Names are what the tester types; none exist in code. Later milestones extend this file with steps 5 onward.
//
// Step 3 (publish the first platform checklist line) needs the checklist commands that arrive in M2-10; until then
// the test asserts the state step 3 starts from (an empty platform layer with no version) and nothing more.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as keyGET } from "@/app/api/v1/key/route";
import { createBackup, importBackup } from "@/lib/client/backup";
import { openFileLogged } from "@/lib/client/files";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { verifyPasscode } from "@/lib/core/passcode";
import { COMMANDS } from "@/lib/domain/commands";
import { can } from "@/lib/domain/permissions";
import type { Db } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { sealKeyNotice } from "@/lib/domain/views/admin";
import { auditPage } from "@/lib/domain/views/audit";
import { verifiedFacilities } from "@/lib/domain/views/directory";
import { verificationSummary } from "@/lib/domain/views/registration";
import { landingMode, resolveSession, signInGroups } from "@/lib/domain/views/session";
import { navFor } from "@/lib/domain/views/nav";
import { __resetKeysForTests } from "@/lib/server/keys";
import { facilityInput, firmInput, newHarness, quickHash, uniqueDbName } from "./helpers";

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

// Steps 5, 9 and 11 of section 8, as far as M2-01 to M2-04 make them possible: registering a facility and a firm,
// opening the PAN copy as a platform admin, verifying both, and the oversight account that cannot verify. Steps 6 to 8
// (tests, checklist, staff), 10 (documents, products), the Authority One confirmation in 11 and the guide in 12 need
// later tasks (M2-05 to M2-16), so they are not simulated here; the ids below are therefore the ones this run produces
// (staff and documents are not created), not the ones the full script predicts.
describe("T-092 steps 5, 9 and 11: registration and verification", () => {
  let owner = { accountId: "", facilityId: "" };
  let firmAdmin = { accountId: "", firmId: "" };

  it("step 5: Owner One registers Proof Range A; it is pending and has its layer and rule v1", async () => {
    h.as(null);
    owner = await h.dispatch("registerFacility", await facilityInput({ email: "owner1@example.test" }));
    expect(owner).toEqual({ accountId: "ACC-0004", facilityId: "ORG-0002" });
    const d = db();
    expect(d.orgs.at(-1)).toMatchObject({ id: "ORG-0002", kind: "facility", name: "Proof Range A", owningBody: "DRDO", facilityKind: "proof_range", verification: { status: "pending" } });
    expect(d.memberships.at(-1)).toMatchObject({ id: "MEM-0004", accountId: "ACC-0004", orgId: "ORG-0002", grants: [{ role: "facility_owner", status: "active" }] });
    expect(d.checklistLayers.map((l) => l.id)).toEqual(["platform", "ORG-0002"]);
    expect(d.priorityRules).toMatchObject([{ facilityId: "ORG-0002", version: 1, createdBy: null, note: "AstraTest defaults, not SOP" }]);
    expect(d.audit.at(-1)).toMatchObject({ action: "org.registered", scope: { facilityId: "ORG-0002" }, actor: { name: "Owner One", orgName: "Proof Range A" } });
    expect(verifiedFacilities(d)).toEqual([]);
    await checkInvariants();
  });

  it("step 9: Firm Admin A registers Alpha Defence Pvt Ltd without a CIN; /facilities still lists nothing", async () => {
    h.as(null);
    firmAdmin = await h.dispatch("registerFirm", await firmInput({ email: "firma@example.test" }));
    expect(firmAdmin).toEqual({ accountId: "ACC-0005", firmId: "ORG-0003" });
    const d = db();
    expect(d.orgs.at(-1)).toMatchObject({ id: "ORG-0003", kind: "firm", name: "Alpha Defence Pvt Ltd", firmType: "startup", evidenceDocIds: ["DOC-0001"], verification: { status: "pending" } });
    expect((d.orgs.at(-1) as { cin?: string }).cin).toBeUndefined();
    expect(d.firmDocuments).toMatchObject([{ id: "DOC-0001", firmId: "ORG-0003", type: "pan", file: { name: "pan-copy.pdf" } }]);
    expect(d.memberships.at(-1)).toMatchObject({ id: "MEM-0005", orgId: "ORG-0003", grants: [{ role: "firm_admin" }] });
    expect(d.audit.at(-1)).toMatchObject({ action: "org.registered", scope: { firmId: "ORG-0003" } });
    expect(verifiedFacilities(d)).toEqual([]);
    await checkInvariants();
  });

  it("step 11: Admin Two opens the PAN copy (access event), verifies the firm with the default note, then the facility", async () => {
    h.as(two.accountId, admin.orgId);
    const pan = db().firmDocuments[0];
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
    expect(d.audit.filter((e) => e.action === "org.verified").map((e) => [e.scope, e.actor?.name])).toEqual([[{ firmId: "ORG-0003" }, "Admin Two"], [{ facilityId: "ORG-0002" }, "Admin Two"]]);
    expect(verifiedFacilities(d).map((f) => f.name)).toEqual(["Proof Range A"]);
    await checkInvariants();
  });

  it("step 12 (part): Oversight One can open /ministry but has no verification controls, and the command refuses", async () => {
    h.as(obs.accountId, admin.orgId);
    expect(can(db(), { accountId: obs.accountId, orgId: admin.orgId }, "oversight.view")).toBe(true);
    expect(can(db(), { accountId: obs.accountId, orgId: admin.orgId }, "platform.verify_orgs")).toBe(false);
    expect(navFor(db(), { accountId: obs.accountId, orgId: admin.orgId }).flatMap((g) => g.items.map((i) => i.href))).not.toContain("/admin/verifications");
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0003", decision: "reject", note: "no" })).rejects.toMatchObject({ code: "forbidden" });
    // the registrants themselves have no way to verify either
    h.as(firmAdmin.accountId, firmAdmin.firmId);
    await expect(h.dispatch("decideVerification", { orgId: "ORG-0003", decision: "verify", note: "self" })).rejects.toMatchObject({ code: "forbidden" });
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
