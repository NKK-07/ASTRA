// M2-05: a facility's staff. Everything goes through the real dispatcher on fake-indexeddb.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { verifyPasscode } from "@/lib/core/passcode";
import { COMMANDS } from "@/lib/domain/commands";
import { LAST_OWNER_MESSAGE, NOT_PROOF_RANGE_MESSAGE, ONLY_OWNER_MESSAGE } from "@/lib/domain/commands/staff";
import { VERIFY_FACILITY_FIRST_MESSAGE } from "@/lib/domain/commands/platform";
import { activeRoles, can, PENDING_RA_MESSAGE } from "@/lib/domain/permissions";
import type { Db, FacilityOrg } from "@/lib/domain/types";
import { validateDb, DB_VALIDATOR_OPTS } from "@/lib/domain/validateDb";
import { visibleAudit } from "@/lib/domain/views/audit";
import { assignableRoles, staffMembers } from "@/lib/domain/views/facility";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, quickHash, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

async function world(kind: "proof_range" | "lab" = "proof_range", verify = true) {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const f = await setupFacility(h, admin, { kind, verify });
  const db = () => h.state()!.db as Db;
  const facility = () => db().orgs.find((o) => o.id === f.facilityId) as FacilityOrg;
  return { h, admin, db, facility, ...f };
}

const NEW_TEST = { name: "Static firing", family: "rocket", trialHours: 2, setupHours: 1, signoffRoles: ["operator" as const] };

describe("addFacilityMember", () => {
  it("the owner adds an operator and a safety officer as new accounts that must choose their own passcode", async () => {
    const { h, db, facility, ownerId, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    const so = await addStaff(h, "Safety One", "so1@example.test", ["safety_officer", "qa_liaison"], "another-initial");
    expect(op).toMatchObject({ accountId: "ACC-0003", membershipId: "MEM-0003" });

    const account = db().accounts.find((a) => a.id === op.accountId)!;
    expect(account).toMatchObject({ name: "Operator One", email: "op1@example.test", mustChangePasscode: true, createdBy: ownerId });
    expect(await verifyPasscode("initial-passcode", account.passcode)).toBe(true);
    expect(JSON.stringify(db())).not.toContain("initial-passcode");

    expect(db().memberships.find((m) => m.id === op.membershipId)).toMatchObject({ orgId: facilityId, grants: [{ role: "operator", status: "active", grantedBy: { accountId: ownerId, roles: ["facility_owner"] } }] });
    expect(db().memberships.find((m) => m.id === so.membershipId)!.grants.map((g) => [g.role, g.status])).toEqual([["safety_officer", "active"], ["qa_liaison", "active"]]);

    // until they choose a passcode they can do nothing; after, they hold the roles
    expect(can(db(), { accountId: op.accountId, orgId: facilityId }, "facility.decide")).toBe(false);
    await chooseOwnPasscode(h, op.accountId, facilityId);
    expect(can(db(), { accountId: op.accountId, orgId: facilityId }, "facility.decide")).toBe(true);
    expect(activeRoles(db(), op.accountId, facilityId)).toEqual(["operator"]);

    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
    expect(facility().customRoles).toEqual([]);
  });

  it("writes audit entries stamped with the owner and scoped to the facility, which a facility member can see", async () => {
    const { h, db, ownerId, facilityId } = await world();
    await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    const entries = db().audit.slice(-3);
    expect(entries.map((e) => e.action)).toEqual(["account.created", "member.added", "role.granted"]);
    for (const e of entries) {
      expect(e.actor).toMatchObject({ accountId: ownerId, name: "Owner One", orgId: facilityId, orgKind: "facility", roles: ["facility_owner"] });
      expect(e.scope).toEqual({ facilityId });
    }
    expect(entries[2].params).toEqual({ role: "Operator", account: "Operator One" });
    const seen = visibleAudit(db(), { accountId: ownerId, orgId: facilityId }).map((e) => e.action);
    expect(seen).toContain("member.added");
    expect(seen).toContain("role.granted");
  });

  it("adds an existing account from this browser by email, and refuses an unknown email or someone already on the staff", async () => {
    const { h, db, admin, facilityId, ownerId } = await world();
    const second = await setupFacility(h, admin, { name: "Lab B", email: "owner2@example.test", kind: "lab" });
    h.as(ownerId, facilityId);
    const r = await h.dispatch("addFacilityMember", { account: { mode: "existing", email: " Owner2@Example.test " }, roles: ["range_officer"] });
    expect(r.accountId).toBe(second.ownerId);
    expect(db().memberships.filter((m) => m.accountId === second.ownerId).map((m) => m.orgId).sort()).toEqual([facilityId, second.facilityId].sort());
    // no new account was made and the existing passcode is untouched
    expect(db().accounts.filter((a) => a.email === "owner2@example.test")).toHaveLength(1);
    expect(db().audit.slice(-2).map((e) => e.action)).toEqual(["member.added", "role.granted"]);

    await expect(h.dispatch("addFacilityMember", { account: { mode: "existing", email: "owner2@example.test" }, roles: ["operator"] })).rejects.toMatchObject({ code: "conflict" });
    await expect(h.dispatch("addFacilityMember", { account: { mode: "existing", email: "nobody@example.test" }, roles: ["operator"] })).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses without roles, with an unknown role, a duplicate email, and a bad form, and creates nothing", async () => {
    const { h, db } = await world();
    const before = db();
    const account = { mode: "new" as const, name: "X", email: "x@example.test", passcode: await quickHash("initial-passcode") };
    await expect(h.dispatch("addFacilityMember", { account, roles: [] })).rejects.toMatchObject({ code: "invalid", message: "Choose at least one role." });
    await expect(h.dispatch("addFacilityMember", { account, roles: ["platform_admin" as never] })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("addFacilityMember", { account, roles: ["custom:ghost"] })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("addFacilityMember", { account: { ...account, email: "owner1@example.test" }, roles: ["operator"] })).rejects.toMatchObject({ code: "conflict" });
    await expect(h.dispatch("addFacilityMember", { account: { ...account, name: " " }, roles: ["operator"] })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("addFacilityMember", { account: undefined as never, roles: ["operator"] })).rejects.toMatchObject({ code: "invalid" });
    expect(db()).toBe(before);
  });

  it("refuses everyone but the owner", async () => {
    const { h, admin, db, facilityId, ownerId } = await world();
    const staff = await addStaff(h, "Operator One", "op1@example.test", ["operator", "safety_officer"]);
    await chooseOwnPasscode(h, staff.accountId, facilityId);
    const account = { mode: "new" as const, name: "Y", email: "y@example.test", passcode: await quickHash("initial-passcode") };
    await expect(h.dispatch("addFacilityMember", { account, roles: ["operator"] })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("grantRole", { membershipId: staff.membershipId, role: "range_officer" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("revokeRole", { membershipId: staff.membershipId, role: "operator" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("addCustomRole", { label: "Instrumentation engineer" })).rejects.toMatchObject({ code: "forbidden" });
    // a platform admin acting for the platform cannot either, and neither can the owner of another facility
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("addFacilityMember", { account, roles: ["operator"] })).rejects.toMatchObject({ code: "forbidden" });
    const other = await setupFacility(h, admin, { name: "Lab B", email: "owner2@example.test", kind: "lab" });
    await expect(h.dispatch("grantRole", { membershipId: staff.membershipId, role: "range_officer" })).rejects.toMatchObject({ code: "not_found" });
    h.as(ownerId, facilityId);
    expect(db().memberships.filter((m) => m.orgId === other.facilityId)).toHaveLength(1);
  });
});

describe("range authority", () => {
  it("is appointed as pending: it holds no range authority capability and says why, until an admin confirms it", async () => {
    const { h, admin, db, facilityId } = await world();
    const ra = await addStaff(h, "Range Authority", "ra@example.test", ["range_authority"]);
    expect(db().memberships.find((m) => m.id === ra.membershipId)!.grants).toMatchObject([{ role: "range_authority", status: "pending_confirmation" }]);
    await chooseOwnPasscode(h, ra.accountId, facilityId);
    expect(activeRoles(db(), ra.accountId, facilityId)).toEqual([]);
    expect(can(db(), { accountId: ra.accountId, orgId: facilityId }, "facility.edit_tests")).toBe(false);
    await expect(h.dispatch("saveTest", NEW_TEST)).rejects.toMatchObject({ code: "forbidden", message: PENDING_RA_MESSAGE });

    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "confirm" });
    expect(activeRoles(db(), ra.accountId, facilityId)).toEqual(["range_authority"]);
    h.as(ra.accountId, facilityId);
    await expect(h.dispatch("saveTest", NEW_TEST)).resolves.toEqual({ testId: "TST-0001" });
    // the range authority can edit tests but not manage staff
    await expect(h.dispatch("addCustomRole", { label: "Extra" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("an admin cannot confirm it while the facility is not verified", async () => {
    const { h, admin, db } = await world("proof_range", false);
    const ra = await addStaff(h, "Range Authority", "ra@example.test", ["range_authority"]);
    h.as(admin.accountId, admin.orgId);
    await expect(h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "confirm" }))
      .rejects.toMatchObject({ code: "not_allowed_in_state", message: VERIFY_FACILITY_FIRST_MESSAGE });
    expect(db().memberships.find((m) => m.id === ra.membershipId)!.grants[0].status).toBe("pending_confirmation");
  });

  it("is not offered, and cannot be appointed, at a lab", async () => {
    const { h, db, facility } = await world("lab");
    expect(assignableRoles(facility()).map((r) => r.role)).not.toContain("range_authority");
    const before = db();
    await expect(addStaff(h, "RA", "ra@example.test", ["range_authority"])).rejects.toMatchObject({ code: "not_allowed_in_state", message: NOT_PROOF_RANGE_MESSAGE });
    expect(db()).toBe(before);
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await expect(h.dispatch("grantRole", { membershipId: op.membershipId, role: "range_authority" })).rejects.toMatchObject({ code: "not_allowed_in_state" });
  });

  it("an admin can refuse the appointment with a reason, and the owner can appoint again", async () => {
    const { h, admin, db, ownerId, facilityId } = await world();
    const ra = await addStaff(h, "Range Authority", "ra@example.test", ["range_authority"]);
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.membershipId, role: "range_authority", decision: "refuse", note: "Wrong person" });
    h.as(ownerId, facilityId);
    expect(staffMembers(db(), facilityId).find((m) => m.accountId === ra.accountId)!.past).toMatchObject([{ role: "range_authority", status: "refused", note: "Wrong person" }]);
    await h.dispatch("grantRole", { membershipId: ra.membershipId, role: "range_authority" });
    expect(db().memberships.find((m) => m.id === ra.membershipId)!.grants.map((g) => g.status)).toEqual(["refused", "pending_confirmation"]);
  });
});

describe("grantRole and revokeRole", () => {
  it("grants another role, refuses one already held or waiting, and keeps the history when a role is removed", async () => {
    const { h, db, ownerId, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await h.dispatch("grantRole", { membershipId: op.membershipId, role: "range_officer" });
    expect(activeRoles(db(), op.accountId, facilityId)).toEqual(["operator", "range_officer"]);
    await expect(h.dispatch("grantRole", { membershipId: op.membershipId, role: "range_officer" })).rejects.toMatchObject({ code: "conflict" });

    h.setNow("2026-11-04T05:00:00.000Z");
    await h.dispatch("revokeRole", { membershipId: op.membershipId, role: "range_officer", note: "Moved to another range" });
    expect(activeRoles(db(), op.accountId, facilityId)).toEqual(["operator"]);
    const grant = db().memberships.find((m) => m.id === op.membershipId)!.grants[1];
    expect(grant).toMatchObject({ role: "range_officer", status: "revoked", note: "Moved to another range", decidedAt: "2026-11-04T05:00:00.000Z", decidedBy: { accountId: ownerId, name: "Owner One" } });
    expect(db().audit.at(-1)).toMatchObject({ action: "role.revoked", actor: { accountId: ownerId }, params: { role: "Range officer", account: "Operator One" } });

    await expect(h.dispatch("revokeRole", { membershipId: op.membershipId, role: "range_officer" })).rejects.toMatchObject({ code: "not_found" });
    // can be granted again: a new grant, the old one stays in the history
    await h.dispatch("grantRole", { membershipId: op.membershipId, role: "range_officer" });
    expect(db().memberships.find((m) => m.id === op.membershipId)!.grants.map((g) => g.status)).toEqual(["active", "revoked", "active"]);
  });

  it("a removed role no longer gives its capability", async () => {
    const { h, db, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await chooseOwnPasscode(h, op.accountId, facilityId);
    expect(can(db(), { accountId: op.accountId, orgId: facilityId }, "facility.decide")).toBe(true);
    h.as(db().accounts.find((a) => a.email === "owner1@example.test")!.id, facilityId);
    await h.dispatch("revokeRole", { membershipId: op.membershipId, role: "operator" });
    expect(can(db(), { accountId: op.accountId, orgId: facilityId }, "facility.decide")).toBe(false);
  });

  it("the last owner cannot be removed, but an owner can be once there is a co-owner", async () => {
    const { h, db, ownerId, facilityId } = await world();
    const owner = db().memberships.find((m) => m.accountId === ownerId && m.orgId === facilityId)!;
    await expect(h.dispatch("revokeRole", { membershipId: owner.id, role: "facility_owner" })).rejects.toMatchObject({ code: "not_allowed_in_state", message: ONLY_OWNER_MESSAGE });

    const co = await addStaff(h, "Co Owner", "co@example.test", ["facility_owner"]);
    // the co-owner cannot act until they choose a passcode; a revocation of the new owner by the first one is fine now
    await h.dispatch("revokeRole", { membershipId: owner.id, role: "facility_owner" });
    expect(activeRoles(db(), ownerId, facilityId)).toEqual([]);
    expect(can(db(), { accountId: ownerId, orgId: facilityId }, "facility.manage_staff")).toBe(false);

    await chooseOwnPasscode(h, co.accountId, facilityId);
    const coMembership = db().memberships.find((m) => m.id === co.membershipId)!;
    await expect(h.dispatch("revokeRole", { membershipId: coMembership.id, role: "facility_owner" })).rejects.toMatchObject({ message: ONLY_OWNER_MESSAGE });
    // and a co-owner is not blocked when removing someone else while an owner remains
    await h.dispatch("grantRole", { membershipId: owner.id, role: "facility_owner" });
    await h.dispatch("revokeRole", { membershipId: owner.id, role: "facility_owner" });
    expect(activeRoles(db(), co.accountId, facilityId)).toEqual(["facility_owner"]);
  });

  it("a pending appointment can be withdrawn like a role", async () => {
    const { h, db } = await world();
    const ra = await addStaff(h, "RA", "ra@example.test", ["range_authority"]);
    await h.dispatch("revokeRole", { membershipId: ra.membershipId, role: "range_authority" });
    expect(db().memberships.find((m) => m.id === ra.membershipId)!.grants[0].status).toBe("revoked");
  });

  it("refuses a person who does not work here", async () => {
    const { h } = await world();
    await expect(h.dispatch("grantRole", { membershipId: "MEM-0099", role: "operator" })).rejects.toMatchObject({ code: "not_found" });
    await expect(h.dispatch("revokeRole", { membershipId: "MEM-0099", role: "operator" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("addCustomRole", () => {
  it("names a role, which can then be granted and used in a test's sign-offs", async () => {
    const { h, db, facility, facilityId } = await world();
    const r = await h.dispatch("addCustomRole", { label: "  Instrumentation   engineer " });
    expect(r).toEqual({ role: "custom:instrumentation-engineer" });
    expect(facility().customRoles).toEqual([{ key: "custom:instrumentation-engineer", label: "Instrumentation engineer" }]);
    expect(db().audit.at(-1)).toMatchObject({ action: "facility.custom_role_added", scope: { facilityId }, params: { role: "Instrumentation engineer" } });

    const person = await addStaff(h, "Instrument One", "ie@example.test", [r.role]);
    await chooseOwnPasscode(h, person.accountId, facilityId);
    expect(activeRoles(db(), person.accountId, facilityId)).toEqual([r.role]);
    expect(can(db(), { accountId: person.accountId, orgId: facilityId }, "facility.raise_request")).toBe(true);
    expect(can(db(), { accountId: person.accountId, orgId: facilityId }, "facility.decide")).toBe(false);
    expect(assignableRoles(facility()).map((a) => a.label)).toContain("Instrumentation engineer");
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("refuses an empty name, a duplicate (even of a standard role), and keeps keys unique", async () => {
    const { h, facility, ownerId } = await world();
    h.as(ownerId, facility().id);
    await expect(h.dispatch("addCustomRole", { label: "  " })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("addCustomRole", { label: "operator" })).rejects.toMatchObject({ code: "conflict" });
    await h.dispatch("addCustomRole", { label: "Lab tech" });
    await expect(h.dispatch("addCustomRole", { label: "LAB  TECH" })).rejects.toMatchObject({ code: "conflict" });
    // two names that slug the same get different keys
    const a = await h.dispatch("addCustomRole", { label: "Fire-control" });
    const b = await h.dispatch("addCustomRole", { label: "Fire control!" });
    expect(a.role).toBe("custom:fire-control");
    expect(b.role).toBe("custom:fire-control-2");
  });
});

describe("staff view", () => {
  it("lists members in the order they joined with current and past roles", async () => {
    const { h, db, facilityId } = await world();
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator", "qa_liaison"]);
    await h.dispatch("revokeRole", { membershipId: op.membershipId, role: "qa_liaison" });
    const list = staffMembers(db(), facilityId);
    expect(list.map((m) => m.name)).toEqual(["Owner One", "Operator One"]);
    expect(list[0].current.map((g) => g.label)).toEqual(["Facility owner"]);
    expect(list[1]).toMatchObject({ mustChangePasscode: true, current: [{ label: "Operator", status: "active" }], past: [{ label: "QA liaison", status: "revoked", decidedByName: "Owner One" }] });
  });
});
