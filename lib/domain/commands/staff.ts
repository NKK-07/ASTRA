// A facility's staff (docs/plan.md 5.5, M2-05): the owner adds people, grants and removes roles, and names new roles.
// Every command acts for the facility the owner is signed in to; none takes a facility id, so nobody can reach another facility's staff.
//
// A new account is created with a passcode the owner chose and `mustChangePasscode: true`, so the owner does not keep knowing it.
// Range authority is the one role that starts as "pending_confirmation": it counts for nothing until a platform admin confirms it
// (commands/platform.ts, confirmRoleGrant).
import { norm } from "../../core/norm";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { assertOwnFacilityCap } from "../permissions";
import { ROLE_LABELS, STD_FACILITY_ROLES, roleLabel } from "../roles";
import { actorStamp } from "../stamp";
import type { Account, Db, FacilityOrg, FacilityRole, Id, Membership, RoleGrant } from "../types";
import { assertEmail, createAccount, type NewAccountInput } from "./auth";
import type { Command, Ctx } from "./types";

export const MAX_CUSTOM_ROLES = 20;
export const MAX_ROLE_LABEL = 60;
export const NOT_PROOF_RANGE_MESSAGE = "A range authority is appointed only at a proof range.";
export const ONLY_OWNER_MESSAGE = "You are the only owner. Make someone else an owner first.";
export const LAST_OWNER_MESSAGE = "The facility must keep at least one active owner.";

export type StaffAccountInput = ({ mode: "new" } & NewAccountInput) | { mode: "existing"; email: string };
export interface AddFacilityMemberInput { account: StaffAccountInput; roles: FacilityRole[] }

/** A role may be held in this facility: a standard facility role, or one of its own custom roles. */
function assertAssignable(facility: FacilityOrg, role: unknown): FacilityRole {
  if (typeof role !== "string") throw new DomainError("invalid", "Choose a role.");
  const isStd = (STD_FACILITY_ROLES as string[]).includes(role);
  const isCustom = role.startsWith("custom:") && facility.customRoles.some((r) => r.key === role);
  if (!isStd && !isCustom) throw new DomainError("invalid", "That role does not exist at this facility.");
  if (role === "range_authority" && facility.facilityKind !== "proof_range") throw new DomainError("not_allowed_in_state", NOT_PROOF_RANGE_MESSAGE);
  return role as FacilityRole;
}

/** The grant a role starts with: range authority waits for an admin, everything else is active at once. */
function newGrant(db: Db, ctx: Ctx, role: FacilityRole): RoleGrant {
  return {
    role, status: role === "range_authority" ? "pending_confirmation" : "active",
    grantedBy: actorStamp(db, ctx.actor!), grantedAt: ctx.now
  };
}

const heldOrWaiting = (m: Membership, role: string): boolean => m.grants.some((g) => g.role === role && (g.status === "active" || g.status === "pending_confirmation"));

/**
 * Adds a person to the facility with one or more roles: either a brand-new account (the owner chooses its first
 * passcode, which the person must replace at first sign-in) or an account that already exists in this browser.
 */
export const addFacilityMember: Command<AddFacilityMemberInput, { accountId: Id; membershipId: Id }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.manage_staff");
  const roles: FacilityRole[] = [];
  if (!Array.isArray(input?.roles) || input.roles.length === 0) throw new DomainError("invalid", "Choose at least one role.");
  for (const r of input.roles) {
    const role = assertAssignable(facility, r);
    if (!roles.includes(role)) roles.push(role);
  }

  let account: Account;
  let created = false;
  if (input.account?.mode === "existing") {
    const email = assertEmail(input.account.email);
    const found = db.accounts.find((a) => a.email === email);
    if (!found || found.disabled) throw new DomainError("not_found", `No account with the email ${email} exists in this browser. Add them as a new account instead.`);
    if (db.memberships.some((m) => m.orgId === facility.id && m.accountId === found.id)) {
      throw new DomainError("conflict", `${found.name} already works at this facility. Give them the role from the staff list instead.`);
    }
    account = found;
  } else if (input.account?.mode === "new") {
    account = createAccount(db, ctx.now, input.account, { createdBy: ctx.actor!.accountId, mustChangePasscode: true });
    created = true;
  } else {
    throw new DomainError("invalid", "Say whether this is a new account or an existing one.");
  }

  const membership: Membership = {
    id: nextId(db, "MEM"), accountId: account.id, orgId: facility.id, createdAt: ctx.now,
    grants: roles.map((r) => newGrant(db, ctx, r))
  };
  db.memberships.push(membership);

  const scope = { facilityId: facility.id };
  if (created) appendAudit(db, ctx, "account.created", { kind: "account", id: account.id }, { account: account.name }, scope);
  appendAudit(db, ctx, "member.added", { kind: "membership", id: membership.id }, { account: account.name, org: facility.name }, scope);
  for (const r of roles) {
    appendAudit(db, ctx, "role.granted", { kind: "membership", id: membership.id }, { role: roleLabel(r, facility.customRoles), account: account.name }, scope);
  }
  return { accountId: account.id, membershipId: membership.id };
};

function memberOf(db: Db, facility: FacilityOrg, membershipId: unknown): { membership: Membership; account: Account } {
  const membership = db.memberships.find((m) => m.id === membershipId && m.orgId === facility.id);
  const account = membership ? db.accounts.find((a) => a.id === membership.accountId) : undefined;
  if (!membership || !account) throw new DomainError("not_found", "That person does not work at this facility.");
  return { membership, account };
}

/** Gives an existing member one more role. A role they already hold, or are waiting to be confirmed for, is refused. */
export const grantRole: Command<{ membershipId: Id; role: FacilityRole }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.manage_staff");
  const { membership, account } = memberOf(db, facility, input?.membershipId);
  const role = assertAssignable(facility, input.role);
  if (heldOrWaiting(membership, role)) {
    throw new DomainError("conflict", `${account.name} already has the role ${roleLabel(role, facility.customRoles)}.`);
  }
  membership.grants.push(newGrant(db, ctx, role));
  appendAudit(db, ctx, "role.granted", { kind: "membership", id: membership.id }, { role: roleLabel(role, facility.customRoles), account: account.name }, { facilityId: facility.id });
};

/**
 * Removes a role: the grant stays in the history, marked removed with who and when. A role that was still waiting for
 * admin confirmation can be withdrawn the same way. The facility must keep at least one active owner.
 */
export const revokeRole: Command<{ membershipId: Id; role: FacilityRole; note?: string }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.manage_staff");
  const { membership, account } = memberOf(db, facility, input?.membershipId);
  const grant = membership.grants.find((g) => g.role === input.role && (g.status === "active" || g.status === "pending_confirmation"));
  if (!grant) throw new DomainError("not_found", "That person does not hold that role.");

  if (grant.role === "facility_owner" && grant.status === "active") {
    const otherOwners = db.memberships.some((m) => m.orgId === facility.id && m.grants.some((g) => g.role === "facility_owner" && g.status === "active" && g !== grant));
    if (!otherOwners) throw new DomainError("not_allowed_in_state", membership.accountId === ctx.actor!.accountId ? ONLY_OWNER_MESSAGE : LAST_OWNER_MESSAGE);
  }
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > 300) throw new DomainError("invalid", "The note can be at most 300 characters.");

  grant.status = "revoked";
  grant.decidedBy = actorStamp(db, ctx.actor!);
  grant.decidedAt = ctx.now;
  if (note) grant.note = note;
  appendAudit(db, ctx, "role.revoked", { kind: "membership", id: membership.id }, { role: roleLabel(grant.role, facility.customRoles), account: account.name }, { facilityId: facility.id });
};

const slugOf = (label: string): string => norm(label).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || "role";

/** Names a new role for this facility, for example “Instrumentation engineer”. Custom roles can review, ask for documents and sign records when a test names them. */
export const addCustomRole: Command<{ label: string }, { role: FacilityRole }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.manage_staff");
  const label = typeof input?.label === "string" ? input.label.trim().replace(/\s+/g, " ") : "";
  if (!label) throw new DomainError("invalid", "Name the role, for example “Instrumentation engineer”.");
  if (label.length > MAX_ROLE_LABEL) throw new DomainError("invalid", `A role name can be at most ${MAX_ROLE_LABEL} characters.`);
  if (facility.customRoles.length >= MAX_CUSTOM_ROLES) throw new DomainError("invalid", `A facility can have at most ${MAX_CUSTOM_ROLES} extra roles.`);
  const taken = [...Object.values(ROLE_LABELS), ...facility.customRoles.map((r) => r.label)].map(norm);
  if (taken.includes(norm(label))) throw new DomainError("conflict", `A role called “${label}” already exists.`);

  const base = slugOf(label);
  let key = `custom:${base}` as FacilityRole & `custom:${string}`;
  for (let n = 2; facility.customRoles.some((r) => r.key === key); n++) key = `custom:${base}-${n}`;
  facility.customRoles.push({ key, label });
  appendAudit(db, ctx, "facility.custom_role_added", { kind: "org", id: facility.id }, { role: label }, { facilityId: facility.id });
  return { role: key };
};
