import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { passcodeRecordProblem } from "@/lib/core/passcode";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { Command } from "@/lib/domain/commands/types";
import { nextId } from "@/lib/domain/ids";
import {
  PENDING_RA_MESSAGE, ROLE_CAPS, assertCan, assertFacilityCap, assertFirmCap, assertPlatformCap, can, type Cap
} from "@/lib/domain/permissions";
import type { ActorStamp, Db, RoleKey } from "@/lib/domain/types";
import { canOpenRegistrationEvidence } from "@/lib/domain/access";
import { appendAudit } from "@/lib/domain/audit";
import { facilityPage } from "@/lib/domain/views/directory";
import { visibleAudit } from "@/lib/domain/views/audit";
import { addStaff, bootstrapAdmin, fileInput, newHarness, quickHash, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

// ---- the matrix of docs/plan.md 4.1, transcribed row by row; PA MO FA FO OP SO RO QL RA CR ----
const R = { PA: "platform_admin", MO: "mod_oversight", FA: "firm_admin", FO: "facility_owner", OP: "operator", SO: "safety_officer", RO: "range_officer", QL: "qa_liaison", RA: "range_authority", CR: "custom:instrumentation" } as const;
type Abbr = keyof typeof R;
const MATRIX: Record<Cap, Abbr[]> = {
  "platform.manage_people": ["PA"],
  "platform.verify_orgs": ["PA"],
  "platform.confirm_roles": ["PA"],
  "platform.edit_checklist": ["PA"],
  "platform.backup": ["PA"],
  "oversight.view": ["PA", "MO"],
  "audit.view_all": ["PA", "MO"],
  "firm.edit_profile": ["FA"],
  "firm.apply": ["FA"],
  "firm.respond": ["FA"],
  "firm.request_slot": ["FA"],
  "firm.view_access_log": ["FA"],
  "firm.add_record_files": ["FA"],
  "firm.publish_passport": ["FA"],
  "facility.edit_profile": ["FO"],
  "facility.edit_tests": ["FO", "RA"],
  "facility.manage_staff": ["FO"],
  "facility.edit_checklist": ["FO", "OP"],
  "facility.review": ["FO", "OP", "SO", "RO", "QL", "RA", "CR"],
  "facility.raise_request": ["FO", "OP", "SO", "RO", "QL", "RA", "CR"],
  "facility.decide": ["FO", "OP"],
  "facility.edit_rule": ["RA"],
  "facility.manage_windows": ["RA"],
  "facility.review_milestone": ["OP", "RA"],
  "facility.create_record": ["FO", "OP", "RO"],
  "facility.add_record_files": ["FO", "OP", "SO", "RO"],
  "facility.enter_result": ["OP", "RO"],
  "facility.seal": ["FO", "OP", "RO"]
};
const ALL_CAPS = Object.keys(MATRIX) as Cap[];
const ALL_ABBRS = Object.keys(R) as Abbr[];

// Test-only command: builds a firm, a facility and one account per role by hand, since registration arrives in M2.
// Roles live in the organisation of their kind (platform roles in the platform org, FA in the firm, the rest in the facility).
const seedPeople: Command<{ platformOrgId: string }, { ids: Record<string, string>; firmId: string; facilityId: string; otherFacilityId: string; otherFirmId: string }> = (d, ctx, input) => {
  const mkOrg = (kind: "firm" | "facility", name: string) => {
    const id = nextId(d, "ORG");
    const base = { id, name, createdAt: ctx.now, createdBy: "ACC-0001", verification: { status: "verified" as const, history: [] } };
    if (kind === "firm") d.orgs.push({ ...base, kind, firmType: "startup", address: { line1: "x", city: "x", state: "x", pin: "000000" }, pan: "AAAAA0000A", signatory: { name: "s", designation: "d" }, evidenceDocIds: [] });
    else d.orgs.push({
      ...base, kind, owningBody: "DRDO", facilityKind: "proof_range", location: { line1: "x", city: "x", state: "x", pin: "000000" },
      nodalOfficer: { name: "n", designation: "d", email: "n@example.com" },
      authorisingLetter: { sha256: "0".repeat(64), name: "l.pdf", size: 1, mime: "application/pdf", declaredUnclassified: { accountId: "ACC-0001", at: ctx.now } },
      description: "", excludedItems: "", safetyLimits: "", numericLimits: [], batching: { calibres: [], instrumentation: [], safetyTemplates: [] },
      customRoles: [{ key: "custom:instrumentation", label: "Instrumentation engineer" }], settings: { firmMayAddRecordFiles: true }
    });
    return id;
  };
  const firmId = mkOrg("firm", "Firm A");
  const otherFirmId = mkOrg("firm", "Firm B");
  const facilityId = mkOrg("facility", "Facility A");
  const otherFacilityId = mkOrg("facility", "Facility B");
  const stamp: ActorStamp = { accountId: "ACC-0001", name: "Admin One", orgId: input.platformOrgId, orgName: "Platform (MoD)", orgKind: "platform", roles: ["platform_admin"] };
  const ids: Record<string, string> = {};
  for (const abbr of ALL_ABBRS) {
    if (abbr === "PA") { ids[abbr] = "ACC-0001"; continue; }
    const id = nextId(d, "ACC");
    ids[abbr] = id;
    d.accounts.push({ id, name: abbr, email: `${abbr.toLowerCase()}@example.com`, passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "", hashB64: "" }, mustChangePasscode: false, createdAt: ctx.now, createdBy: null, disabled: false });
    const orgId = abbr === "MO" ? input.platformOrgId : abbr === "FA" ? firmId : facilityId;
    const role = R[abbr] as RoleKey;
    d.memberships.push({ id: nextId(d, "MEM"), accountId: id, orgId, createdAt: ctx.now, grants: [{ role, status: "active", grantedBy: stamp, grantedAt: ctx.now }] });
  }
  return { ids, firmId, facilityId, otherFacilityId, otherFirmId };
};
const setFlag: Command<{ accountId: string; mustChange?: boolean; disabled?: boolean; status?: "pending_confirmation" | "revoked" | "refused" }> = (d, _c, i) => {
  const a = d.accounts.find((x) => x.id === i.accountId)!;
  if (i.mustChange !== undefined) a.mustChangePasscode = i.mustChange;
  if (i.disabled !== undefined) a.disabled = i.disabled;
  if (i.status) for (const m of d.memberships) if (m.accountId === i.accountId) for (const g of m.grants) g.status = i.status;
};
const COMMANDS_PLUS = { ...COMMANDS, seedPeople, setFlag };

async function world() {
  const h = newHarness(COMMANDS_PLUS);
  const admin = await bootstrapAdmin(h);
  const s = await h.dispatch("seedPeople", { platformOrgId: admin.orgId });
  const db = () => h.state()!.db as Db;
  const orgOf = (abbr: Abbr) => (abbr === "PA" || abbr === "MO" ? admin.orgId : abbr === "FA" ? s.firmId : s.facilityId);
  return { h, admin, s, db, orgOf };
}

describe("permissions matrix (docs/plan.md 4.1)", () => {
  it("ROLE_CAPS holds exactly the matrix", () => {
    for (const abbr of ALL_ABBRS) {
      const key = (R[abbr].startsWith("custom:") ? "custom" : R[abbr]) as keyof typeof ROLE_CAPS;
      const expected = ALL_CAPS.filter((c) => MATRIX[c].includes(abbr)).sort();
      expect([...ROLE_CAPS[key]].sort(), abbr).toEqual(expected);
    }
  });

  it("every row, both ways: a role can do the capability exactly when the matrix says Y", async () => {
    const { s, db, orgOf } = await world();
    const wrong: string[] = [];
    for (const abbr of ALL_ABBRS) {
      const actor = { accountId: s.ids[abbr], orgId: orgOf(abbr) };
      for (const cap of ALL_CAPS) {
        const expected = MATRIX[cap].includes(abbr);
        if (can(db(), actor, cap) !== expected) wrong.push(`${abbr} ${cap} expected ${expected}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("grants nothing without a session or an organisation", async () => {
    const { s, db } = await world();
    for (const cap of ALL_CAPS) {
      expect(can(db(), null, cap)).toBe(false);
      expect(can(db(), { accountId: s.ids.PA, orgId: null }, cap)).toBe(false);
    }
  });

  it("a role held in the wrong kind of organisation grants nothing", async () => {
    const { s, db } = await world();
    // the facility owner acting "for" the firm, and a platform admin acting for the facility, have no membership there
    expect(can(db(), { accountId: s.ids.FO, orgId: s.firmId }, "facility.decide")).toBe(false);
    expect(can(db(), { accountId: s.ids.PA, orgId: s.facilityId }, "platform.backup")).toBe(false);
  });

  it("refuses an account that must change its passcode, or is disabled, whatever its roles", async () => {
    const { h, s, db, orgOf } = await world();
    await h.dispatch("setFlag", { accountId: s.ids.FO, mustChange: true });
    expect(can(db(), { accountId: s.ids.FO, orgId: orgOf("FO") }, "facility.decide")).toBe(false);
    await h.dispatch("setFlag", { accountId: s.ids.FO, mustChange: false, disabled: true });
    expect(can(db(), { accountId: s.ids.FO, orgId: orgOf("FO") }, "facility.decide")).toBe(false);
  });

  it("a range authority that is waiting for confirmation has no range authority capabilities", async () => {
    const { h, s, db, orgOf } = await world();
    await h.dispatch("setFlag", { accountId: s.ids.RA, status: "pending_confirmation" });
    const actor = { accountId: s.ids.RA, orgId: orgOf("RA") };
    expect(can(db(), actor, "facility.edit_rule")).toBe(false);
    expect(can(db(), actor, "facility.manage_windows")).toBe(false);
    expect(() => assertCan(db(), actor, "facility.edit_rule")).toThrow(PENDING_RA_MESSAGE);
    await h.dispatch("setFlag", { accountId: s.ids.RA, status: "revoked" });
    expect(() => assertCan(db(), actor, "facility.edit_rule")).toThrow("Your role in this organisation cannot do that.");
  });

  it("assertFacilityCap and assertFirmCap also check ownership", async () => {
    const { s, db, orgOf } = await world();
    const fo = { accountId: s.ids.FO, orgId: orgOf("FO") };
    expect(assertFacilityCap(db(), fo, s.facilityId, "facility.decide").accountId).toBe(s.ids.FO);
    expect(() => assertFacilityCap(db(), fo, s.otherFacilityId, "facility.decide")).toThrow(/another facility/);
    expect(() => assertFacilityCap(db(), fo, s.firmId, "facility.decide")).toThrow(/another facility/);
    expect(() => assertFacilityCap(db(), null, s.facilityId, "facility.decide")).toThrow("Sign in first.");

    const fa = { accountId: s.ids.FA, orgId: orgOf("FA") };
    expect(assertFirmCap(db(), fa, s.firmId, "firm.apply").orgId).toBe(s.firmId);
    expect(() => assertFirmCap(db(), fa, s.otherFirmId, "firm.apply")).toThrow(/another firm/);
    expect(() => assertFirmCap(db(), fo, s.firmId, "firm.apply")).toThrow();
  });

  it("assertPlatformCap needs a platform organisation", async () => {
    const { s, db, orgOf, admin } = await world();
    expect(assertPlatformCap(db(), { accountId: s.ids.PA, orgId: admin.orgId }, "platform.backup").orgId).toBe(admin.orgId);
    expect(() => assertPlatformCap(db(), { accountId: s.ids.MO, orgId: orgOf("MO") }, "platform.backup")).toThrow();
    expect(() => assertPlatformCap(db(), null, "platform.backup")).toThrow("Sign in first.");
  });
});

describe("platform commands refuse every other role (real dispatcher)", () => {
  it("addPlatformMember and backupExported are forbidden for each non-admin role, with the right organisation", async () => {
    const { h, s, orgOf } = await world();
    const input = { name: "X", email: "x@example.com", role: "platform_admin" as const, passcode: await quickHash("long-enough") };
    for (const abbr of ALL_ABBRS.filter((a) => a !== "PA")) {
      h.as(s.ids[abbr], orgOf(abbr));
      await expect(h.dispatch("addPlatformMember", input), abbr).rejects.toMatchObject({ code: "forbidden" });
      await expect(h.dispatch("backupExported", undefined), abbr).rejects.toMatchObject({ code: "forbidden" });
    }
    // and an actor from a facility acting under a platform org id it does not belong to
    h.as(s.ids.FO, "ORG-0001");
    await expect(h.dispatch("addPlatformMember", input)).rejects.toMatchObject({ code: "forbidden" });
    expect(passcodeRecordProblem(input.passcode)).toBeNull();
  });
});

// ---- S12: a sweep over the whole command registry. It grows by itself as commands are added. ----
// A command is either in PUBLIC_COMMANDS (it acts before or without a session, and says why) or it must refuse a
// signed-out actor and an actor from a foreign organisation with `forbidden`, BEFORE it looks at the input.
// Adding a command without a permission check fails here; adding a public one needs an explicit entry and a reason.
const PUBLIC_COMMANDS: Record<string, string> = {
  bootstrapPlatform: "creates the first admin; refuses when the platform already exists",
  recordSignIn: "acts for the account that just proved its passcode; refuses an unknown or disabled account",
  recordSignOut: "acts only on the session account",
  changePasscode: "acts only on the session account and checks the previous hash",
  registerFirm: "a visitor registers; it creates the account and the firm, and refuses until the platform exists",
  registerFacility: "a visitor registers; it creates the account and the facility, and refuses until the platform exists"
};

describe("every registered command refuses unauthenticated and foreign actors (registry sweep)", () => {
  it("lists only commands that exist, and leaves at least one command to sweep", () => {
    for (const name of Object.keys(PUBLIC_COMMANDS)) expect(Object.keys(COMMANDS), name).toContain(name);
    expect(Object.keys(COMMANDS).filter((n) => !(n in PUBLIC_COMMANDS)).length).toBeGreaterThan(0);
  });

  it("refuses with `forbidden`, changes nothing, for each non-public command", async () => {
    const { h, admin, s } = await world();
    const actors: { label: string; who: [string | null, string | null] }[] = [
      { label: "signed out", who: [null, null] },
      { label: "unknown account", who: ["ACC-0099", admin.orgId] },
      { label: "admin acting for a facility they do not belong to", who: [s.ids.PA, s.facilityId] },
      { label: "facility owner acting for a firm", who: [s.ids.FO, s.firmId] },
      { label: "admin acting for an organisation that does not exist", who: [s.ids.PA, "ORG-0099"] },
      { label: "account with no organisation chosen", who: [s.ids.PA, null] }
    ];
    const swept = Object.keys(COMMANDS).filter((n) => !(n in PUBLIC_COMMANDS));
    const dispatch = h.dispatch as unknown as (n: string, i: unknown) => Promise<unknown>;
    const failures: string[] = [];
    for (const name of swept) {
      for (const a of actors) {
        for (const input of [undefined, {}]) {
          h.as(a.who[0], a.who[1]);
          const before = h.state()!;
          try {
            await dispatch(name, input);
            failures.push(`${name} as ${a.label} with ${JSON.stringify(input)}: succeeded`);
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (code !== "forbidden") failures.push(`${name} as ${a.label} with ${JSON.stringify(input)}: threw ${code ?? String(e)}`);
          }
          if (h.state()!.rev !== before.rev || h.state()!.db !== before.db) failures.push(`${name} as ${a.label}: changed the database`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it("the public commands do not let a signed-out visitor change an existing platform", async () => {
    const { h } = await world();
    h.as(null);
    const before = h.state()!;
    await expect(h.dispatch("bootstrapPlatform", { name: "X", email: "x@example.com", passcode: await quickHash("another-pass"), orgName: "Second" })).rejects.toBeTruthy();
    await h.dispatch("recordSignOut", undefined).catch(() => undefined); // signed out: a no-op or a refusal, never a change
    await expect(h.dispatch("changePasscode", { previousHashB64: "x", passcode: await quickHash("another-pass") })).rejects.toBeTruthy();
    expect(h.state()!.db).toBe(before.db);
  });
});

// ---- M2-16: the matrix rows that are not capabilities (evidence, finding facilities, audit scope), both ways ----
// They need data a role can read, so the world gets two more test-only commands in place of hand-built state.
const seedTest: Command<{ facilityId: string }> = (d, ctx, i) => {
  d.facilityTests.push({
    id: nextId(d, "TST"), facilityId: i.facilityId, name: "Static firing", family: "rocket", standards: [], trialHours: 1, setupHours: 0,
    signoffRoles: ["range_officer"], active: true, createdAt: ctx.now, updatedAt: ctx.now
  });
};
const seedAudit: Command<{ firmId: string; facilityId: string; otherFacilityId: string }> = (d, ctx, i) => {
  for (const scope of [{ firmId: i.firmId }, { facilityId: i.facilityId }, { facilityId: i.otherFacilityId }, {}]) {
    appendAudit(d, ctx, "document.added", { kind: "document", id: "DOC-0001" }, {}, scope);
  }
};
const COMMANDS_MORE = { ...COMMANDS_PLUS, seedTest, seedAudit };

async function worldMore() {
  const h = newHarness(COMMANDS_MORE);
  const admin = await bootstrapAdmin(h);
  const s = await h.dispatch("seedPeople", { platformOrgId: admin.orgId });
  await h.dispatch("seedTest", { facilityId: s.facilityId });
  await h.dispatch("seedAudit", { firmId: s.firmId, facilityId: s.facilityId, otherFacilityId: s.otherFacilityId });
  const db = () => h.state()!.db as Db;
  const actorOf = (abbr: Abbr) => ({ accountId: s.ids[abbr], orgId: abbr === "PA" || abbr === "MO" ? admin.orgId : abbr === "FA" ? s.firmId : s.facilityId });
  return { h, admin, s, db, actorOf };
}

describe("matrix rows that are not capabilities (docs/plan.md 4.1), both ways", () => {
  it("open firm registration evidence: platform admin and the firm's own firm admin, nobody else", async () => {
    const { s, db, actorOf } = await worldMore();
    for (const abbr of ALL_ABBRS) {
      const expected = abbr === "PA" || abbr === "FA";
      expect(canOpenRegistrationEvidence(db(), actorOf(abbr), s.firmId), `${abbr} on its own firm`).toBe(expected);
    }
    // a firm admin cannot open another firm's evidence; nobody signed out can open any
    expect(canOpenRegistrationEvidence(db(), actorOf("FA"), s.otherFirmId)).toBe(false);
    expect(canOpenRegistrationEvidence(db(), null, s.firmId)).toBe(false);
  });

  it("find facilities and read a facility page: every role can", async () => {
    const { s, db, actorOf } = await worldMore();
    for (const abbr of ALL_ABBRS) {
      const page = facilityPage(db(), actorOf(abbr), s.facilityId);
      expect(page.status, abbr).toBe("ok");
      // only a firm admin is offered to start an application
      expect(page.status === "ok" && page.canStartApplication, abbr).toBe(abbr === "FA");
    }
  });

  it("view audit log: platform admin and MoD oversight see every entry; everyone else only their own organisation's scope", async () => {
    const { s, db, actorOf } = await worldMore();
    const scoped = db().audit.filter((e) => e.action === "document.added");
    expect(scoped).toHaveLength(4);
    for (const abbr of ALL_ABBRS) {
      const seen = visibleAudit(db(), actorOf(abbr)).filter((e) => e.action === "document.added").map((e) => JSON.stringify(e.scope));
      const expected = abbr === "PA" || abbr === "MO" ? scoped.map((e) => JSON.stringify(e.scope))
        : abbr === "FA" ? [JSON.stringify({ firmId: s.firmId })] : [JSON.stringify({ facilityId: s.facilityId })];
      expect(seen, abbr).toEqual(expected);
    }
    expect(visibleAudit(db(), null)).toEqual([]);
  });
});

// ---- M2-16: an actor with the right role in a DIFFERENT organisation of the same kind ----
// The sweep above uses actors with no standing at all. This one is the harder case: a facility owner or a firm admin
// (who may use the command) reaching for another facility's or firm's records by id.
describe("an owner or firm admin of another organisation cannot reach these records by id", () => {
  it("every command that takes an id refuses, and the stored document does not change", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const a = await setupFacility(h, admin, { name: "Proof Range A", email: "owner-a@example.test" });
    const staffA = await addStaff(h, "Operator A", "operator-a@example.test", ["operator"]);
    const testA = await h.dispatch("saveTest", { name: "Static firing", family: "rocket", trialHours: 1, setupHours: 0, signoffRoles: ["range_officer"] });
    const b = await setupFacility(h, admin, { name: "Proof Range B", email: "owner-b@example.test" });
    const firmA = await setupFirm(h, admin, { name: "Alpha Defence", email: "firma@example.test" });
    const docA = await h.dispatch("addFirmDocument", { type: "other", file: await fileInput("a.pdf") });
    const productA = await h.dispatch("saveProduct", { name: "Product A", category: "Rocket", energetic: false });
    const linkA = await h.dispatch("saveSchemeLink", { scheme: "idex", reference: "R-1" });
    const firmB = await setupFirm(h, admin, { name: "Beta Systems", email: "firmb@example.test" });
    const panA = h.state()!.db.firmDocuments.find((d) => d.firmId === firmA.firmId)!;

    const attempts: { who: string; as: [string, string]; name: string; input: unknown }[] = [
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "saveTest", input: { id: testA.testId, name: "Renamed", family: "rocket", trialHours: 1, setupHours: 0, signoffRoles: ["range_officer"] } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "deactivateTest", input: { id: testA.testId } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "grantRole", input: { membershipId: staffA.membershipId, role: "safety_officer" } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "revokeRole", input: { membershipId: staffA.membershipId, role: "operator" } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "decideVerification", input: { orgId: a.facilityId, decision: "reject", note: "no" } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "confirmRoleGrant", input: { membershipId: staffA.membershipId, role: "operator", decision: "confirm" } },
      { who: "owner of B", as: [b.ownerId, b.facilityId], name: "logFileAccess", input: { context: { kind: "registration_evidence", id: panA.id }, sha256: panA.file.sha256, action: "open" } },
      { who: "firm admin of B", as: [firmB.accountId, firmB.firmId], name: "archiveFirmDocument", input: { id: docA.documentId } },
      { who: "firm admin of B", as: [firmB.accountId, firmB.firmId], name: "saveProduct", input: { id: productA.productId, name: "Taken over", category: "Rocket", energetic: true } },
      { who: "firm admin of B", as: [firmB.accountId, firmB.firmId], name: "saveSchemeLink", input: { id: linkA.schemeLinkId, scheme: "idex", reference: "R-2" } },
      { who: "firm admin of B", as: [firmB.accountId, firmB.firmId], name: "decideVerification", input: { orgId: firmA.firmId, decision: "reject", note: "no" } },
      { who: "firm admin of B", as: [firmB.accountId, firmB.firmId], name: "logFileAccess", input: { context: { kind: "registration_evidence", id: panA.id }, sha256: panA.file.sha256, action: "open" } }
    ];
    const dispatch = h.dispatch as unknown as (n: string, i: unknown) => Promise<unknown>;
    const failures: string[] = [];
    for (const at of attempts) {
      h.as(at.as[0], at.as[1]);
      const stored = JSON.stringify(h.state()!.db);
      try {
        await dispatch(at.name, at.input);
        failures.push(`${at.who} ${at.name}: succeeded`);
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code !== "forbidden" && code !== "not_found") failures.push(`${at.who} ${at.name}: threw ${code ?? String(e)}`);
      }
      if (JSON.stringify(h.state()!.db) !== stored) failures.push(`${at.who} ${at.name}: changed the database`);
    }
    expect(failures).toEqual([]);
  });
});
