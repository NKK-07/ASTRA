// Who may do what: the permissions matrix of docs/plan.md section 4.1, as data and as checks.
// The UI hides controls the actor cannot use; these checks are the real ones and every command calls one.
import { DomainError } from "./errors";
import { activeRoles, type ActorRef } from "./stamp";
import type { Db, FacilityOrg, FirmOrg, Id, Membership, Org, RoleKey } from "./types";

export { activeRoles } from "./stamp";

export type Cap =
  | "platform.manage_people" | "platform.verify_orgs" | "platform.confirm_roles" | "platform.edit_checklist" | "platform.backup"
  | "oversight.view" | "audit.view_all"
  | "firm.edit_profile" | "firm.apply" | "firm.respond" | "firm.request_slot" | "firm.view_access_log" | "firm.add_record_files" | "firm.publish_passport"
  | "facility.edit_profile" | "facility.edit_tests" | "facility.manage_staff" | "facility.edit_checklist"
  | "facility.review" | "facility.raise_request" | "facility.decide" | "facility.edit_rule" | "facility.manage_windows"
  | "facility.review_milestone" | "facility.create_record" | "facility.add_record_files" | "facility.enter_result" | "facility.seal";

export type CapRole = Exclude<RoleKey, `custom:${string}`> | "custom";

const FACILITY_VIEW_AND_ASK: Cap[] = ["facility.review", "facility.raise_request"];

/** Exactly the matrix in 4.1. Rows that are not capabilities (finding facilities, verifying a record, signing as a role) are handled where they happen. */
export const ROLE_CAPS: Record<CapRole, Cap[]> = {
  platform_admin: ["platform.manage_people", "platform.verify_orgs", "platform.confirm_roles", "platform.edit_checklist", "platform.backup", "oversight.view", "audit.view_all"],
  mod_oversight: ["oversight.view", "audit.view_all"],
  firm_admin: ["firm.edit_profile", "firm.apply", "firm.respond", "firm.request_slot", "firm.view_access_log", "firm.add_record_files", "firm.publish_passport"],
  facility_owner: [
    "facility.edit_profile", "facility.edit_tests", "facility.manage_staff", "facility.edit_checklist", ...FACILITY_VIEW_AND_ASK,
    "facility.decide", "facility.create_record", "facility.add_record_files", "facility.seal"
  ],
  operator: [
    "facility.edit_checklist", ...FACILITY_VIEW_AND_ASK, "facility.decide", "facility.review_milestone",
    "facility.create_record", "facility.add_record_files", "facility.enter_result", "facility.seal"
  ],
  safety_officer: [...FACILITY_VIEW_AND_ASK, "facility.add_record_files"],
  range_officer: [...FACILITY_VIEW_AND_ASK, "facility.create_record", "facility.add_record_files", "facility.enter_result", "facility.seal"],
  qa_liaison: [...FACILITY_VIEW_AND_ASK],
  range_authority: [...FACILITY_VIEW_AND_ASK, "facility.edit_tests", "facility.edit_rule", "facility.manage_windows", "facility.review_milestone"],
  custom: [...FACILITY_VIEW_AND_ASK]
};

const capRole = (r: RoleKey): CapRole => (r.startsWith("custom:") ? "custom" : (r as CapRole));

/** Which kind of organisation a role can be held in. A role held in the wrong kind of organisation grants nothing. */
const ROLE_ORG_KIND: Record<CapRole, Org["kind"]> = {
  platform_admin: "platform", mod_oversight: "platform", firm_admin: "firm",
  facility_owner: "facility", operator: "facility", safety_officer: "facility", range_officer: "facility",
  qa_liaison: "facility", range_authority: "facility", custom: "facility"
};

export const FORCED_CHANGE_MESSAGE = "Choose a new passcode first.";
export const PENDING_RA_MESSAGE = "Your range authority appointment is waiting for admin confirmation.";

type Who = { accountId: Id; orgId: Id | null } | null | undefined;

function capsOf(db: Db, accountId: Id, orgId: Id): { caps: Set<Cap>; org: Org } | null {
  const org = db.orgs.find((o) => o.id === orgId);
  if (!org) return null;
  const caps = new Set<Cap>();
  for (const role of activeRoles(db, accountId, orgId)) {
    const r = capRole(role);
    if (ROLE_ORG_KIND[r] === org.kind) for (const c of ROLE_CAPS[r]) caps.add(c);
  }
  return { caps, org };
}

/** Whether the actor holds the capability through an active role in the organisation they are acting for. */
export function can(db: Db, actor: Who, cap: Cap): boolean {
  if (!actor || !actor.orgId) return false;
  const account = db.accounts.find((a) => a.id === actor.accountId);
  if (!account || account.disabled || account.mustChangePasscode) return false;
  return capsOf(db, actor.accountId, actor.orgId)?.caps.has(cap) ?? false;
}

/** Why `can` said no, in words for the person. */
function refusal(db: Db, actor: Who, cap: Cap): string {
  if (!actor) return "Sign in first.";
  const account = db.accounts.find((a) => a.id === actor.accountId);
  if (!account || account.disabled) return "That account cannot act.";
  if (account.mustChangePasscode) return FORCED_CHANGE_MESSAGE;
  if (!actor.orgId) return "Choose an organisation first.";
  const m = db.memberships.find((x) => x.accountId === actor.accountId && x.orgId === actor.orgId);
  if (m?.grants.some((g) => g.role === "range_authority" && g.status === "pending_confirmation") && ROLE_CAPS.range_authority.includes(cap)) {
    return PENDING_RA_MESSAGE;
  }
  return "Your role in this organisation cannot do that.";
}

export function assertCan(db: Db, actor: Who, cap: Cap, message?: string): void {
  if (!can(db, actor, cap)) throw new DomainError("forbidden", message ?? refusal(db, actor, cap));
}

function membershipOf(db: Db, actor: { accountId: Id; orgId: Id | null }): Membership {
  const m = db.memberships.find((x) => x.accountId === actor.accountId && x.orgId === actor.orgId);
  if (!m) throw new DomainError("forbidden", "You are not a member of this organisation.");
  return m;
}

/** Capability in the platform organisation the actor is acting for. Returns the membership. */
export function assertPlatformCap(db: Db, actor: ActorRef | null, cap: Cap): Membership {
  assertCan(db, actor, cap);
  const org = db.orgs.find((o) => o.id === actor!.orgId);
  if (org?.kind !== "platform") throw new DomainError("forbidden", "That needs a platform account.");
  return membershipOf(db, actor!);
}

/** Capability and ownership in one call: the actor must be acting for this very facility. */
export function assertFacilityCap(db: Db, actor: ActorRef | null, facilityId: Id, cap: Cap, message?: string): Membership {
  assertCan(db, actor, cap, message);
  const org = db.orgs.find((o) => o.id === facilityId);
  if (org?.kind !== "facility" || actor!.orgId !== facilityId) throw new DomainError("forbidden", "That belongs to another facility.");
  return membershipOf(db, actor!);
}

/**
 * For commands that take no facility id: the actor acts for their own facility. Checks the capability first (so a
 * signed-out or foreign actor is refused before the input is read) and returns that facility.
 */
export function assertOwnFacilityCap(db: Db, actor: ActorRef | null, cap: Cap, message?: string): FacilityOrg {
  assertFacilityCap(db, actor, actor?.orgId ?? "", cap, message);
  return facilityOf(db, actor!.orgId!)!;
}

/** Capability and ownership in one call: the actor must be acting for this very firm. */
export function assertFirmCap(db: Db, actor: ActorRef | null, firmId: Id, cap: Cap, message?: string): Membership {
  assertCan(db, actor, cap, message);
  const org = db.orgs.find((o) => o.id === firmId);
  if (org?.kind !== "firm" || actor!.orgId !== firmId) throw new DomainError("forbidden", "That belongs to another firm.");
  return membershipOf(db, actor!);
}

/**
 * For commands that take no firm id: the actor acts for their own firm. Checks the capability first (so a signed-out or
 * foreign actor is refused before the input is read) and returns that firm.
 */
export function assertOwnFirmCap(db: Db, actor: ActorRef | null, cap: Cap, message?: string): FirmOrg {
  assertFirmCap(db, actor, actor?.orgId ?? "", cap, message);
  return firmOf(db, actor!.orgId!)!;
}

/** Typed lookups for commands that already passed an assert above. */
export const facilityOf = (db: Db, id: Id): FacilityOrg | undefined => db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);
export const firmOf = (db: Db, id: Id): FirmOrg | undefined => db.orgs.find((o): o is FirmOrg => o.kind === "firm" && o.id === id);
