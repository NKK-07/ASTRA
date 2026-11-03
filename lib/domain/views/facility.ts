// What a facility's own pages show (docs/plan.md 5.5, 6.1; M2-05 to M2-07). Pure.
import { can, activeRoles } from "../permissions";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, STD_FACILITY_ROLES, roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, FacilityRole, FacilityTest, Id, ISODate, ISODateTime, RoleGrant, RoleKey, SignoffRole, WindowStatus } from "../types";

export const facilityById = (db: Db, id: Id | null | undefined): FacilityOrg | undefined =>
  db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);

// ---------- staff (M2-05) ----------

export interface StaffGrant {
  role: RoleKey; label: string; status: RoleGrant["status"];
  grantedByName: string; grantedAt: ISODateTime; decidedByName: string | null; decidedAt: ISODateTime | null; note: string | null;
}
export interface StaffMember {
  membershipId: Id; accountId: Id; name: string; email: string; mustChangePasscode: boolean;
  /** Roles that are active or waiting for confirmation, oldest first. */
  current: StaffGrant[];
  /** Roles that were removed or refused. */
  past: StaffGrant[];
}

/** Everyone who belongs to the facility, in the order they joined. */
export function staffMembers(db: Db, facilityId: Id): StaffMember[] {
  const facility = facilityById(db, facilityId);
  if (!facility) return [];
  const out: StaffMember[] = [];
  for (const m of db.memberships) {
    if (m.orgId !== facilityId) continue;
    const a = db.accounts.find((x) => x.id === m.accountId);
    if (!a) continue;
    const grants: StaffGrant[] = m.grants.map((g) => ({
      role: g.role, label: roleLabel(g.role, facility.customRoles), status: g.status,
      grantedByName: g.grantedBy.name, grantedAt: g.grantedAt, decidedByName: g.decidedBy?.name ?? null, decidedAt: g.decidedAt ?? null, note: g.note ?? null
    }));
    out.push({
      membershipId: m.id, accountId: a.id, name: a.name, email: a.email, mustChangePasscode: a.mustChangePasscode,
      current: grants.filter((g) => g.status === "active" || g.status === "pending_confirmation"),
      past: grants.filter((g) => g.status === "revoked" || g.status === "refused")
    });
  }
  return out;
}

export interface AssignableRole { role: FacilityRole; label: string; description: string }

/** The roles an owner can give at this facility: standard ones (range authority only at a proof range), then the facility's own. */
export function assignableRoles(facility: FacilityOrg): AssignableRole[] {
  const std = STD_FACILITY_ROLES.filter((r) => r !== "range_authority" || facility.facilityKind === "proof_range")
    .map((r): AssignableRole => ({ role: r, label: r === "facility_owner" ? "Co-owner" : ROLE_LABELS[r], description: ROLE_DESCRIPTIONS[r] }));
  const custom = facility.customRoles.map((r): AssignableRole => ({
    role: r.key, label: r.label, description: "A role you named. It can review applications and ask for documents, and can sign trial records when a test names it."
  }));
  return [...std, ...custom];
}

// ---------- tests and lists (M2-07) ----------

/** A facility's tests, active ones first and then removed ones, each group by name. */
export function testsOf(db: Db, facilityId: Id): FacilityTest[] {
  return db.facilityTests.filter((t) => t.facilityId === facilityId).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
}
export const activeTestsOf = (db: Db, facilityId: Id): FacilityTest[] => testsOf(db, facilityId).filter((t) => t.active);

/** Sign-off roles a test can name at this facility: its standard roles, its own roles, and the firm representative. */
export function signoffChoices(facility: FacilityOrg): { role: SignoffRole; label: string }[] {
  return [
    ...STD_FACILITY_ROLES.map((r) => ({ role: r as SignoffRole, label: ROLE_LABELS[r] })),
    ...facility.customRoles.map((r) => ({ role: r.key as SignoffRole, label: r.label })),
    { role: "firm_representative" as SignoffRole, label: "Firm representative" }
  ];
}
export const signoffLabel = (facility: FacilityOrg, role: SignoffRole): string => (role === "firm_representative" ? "Firm representative" : roleLabel(role, facility.customRoles));

// ---------- overview (M2-06) ----------

export interface OwnerStep { key: "profile" | "test" | "checklist" | "staff" | "range_authority"; doneOn: ISODateTime | null; optional?: boolean; waitingForAdmin?: boolean }
export interface WaitingItem { key: string; label: string; count: number; href: string }
export interface RangeAuthorityPanel {
  ruleVersion: number;
  window: { id: Id; status: WindowStatus; closesOn: ISODate } | null;
  nextAction: string;
}
export interface FacilityOverview {
  facility: FacilityOrg;
  isOwner: boolean;
  /** Set-up steps; empty for anyone who is not an owner. */
  steps: OwnerStep[];
  /** Things waiting for this person. A section with nothing in it is not listed. */
  waiting: WaitingItem[];
  /** The person is range authority and the facility is a proof range. */
  rangeAuthority: RangeAuthorityPanel | null;
  /** The person was appointed range authority and an admin has not confirmed it yet. */
  pendingRangeAuthority: boolean;
}

const earliest = (times: (string | undefined | null)[]): ISODateTime | null => {
  const t = times.filter((x): x is string => !!x).sort();
  return t[0] ?? null;
};

function ownerSteps(db: Db, facility: FacilityOrg): OwnerStep[] {
  const layer = db.checklistLayers.find((l) => l.kind === "facility" && l.facilityId === facility.id);
  const members = db.memberships.filter((m) => m.orgId === facility.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const steps: OwnerStep[] = [
    { key: "profile", doneOn: earliest(db.audit.filter((e) => e.action === "facility.profile_updated" && e.scope.facilityId === facility.id).map((e) => e.at)) },
    { key: "test", doneOn: earliest(db.facilityTests.filter((t) => t.facilityId === facility.id && t.active).map((t) => t.createdAt)) },
    { key: "checklist", doneOn: layer?.versions[0]?.publishedAt ?? null },
    { key: "staff", optional: true, doneOn: members[1]?.createdAt ?? null }
  ];
  if (facility.facilityKind === "proof_range") {
    const ra = db.memberships.filter((m) => m.orgId === facility.id).flatMap((m) => m.grants).filter((g) => g.role === "range_authority" && (g.status === "active" || g.status === "pending_confirmation"));
    steps.push({ key: "range_authority", doneOn: earliest(ra.map((g) => g.grantedAt)), waitingForAdmin: ra.length > 0 && !ra.some((g) => g.status === "active") });
  }
  return steps;
}

const WINDOW_NEXT: Record<WindowStatus, string> = {
  draft: "Open the window for requests.",
  open: "Wait for requests, then close the window on its closing date.",
  closed: "Run the allocation.",
  proposed: "Check the allocation, then publish it.",
  published: "Nothing more to do for this window."
};

function waitingFor(db: Db, actor: ActorRef, facility: FacilityOrg, roles: RoleKey[]): WaitingItem[] {
  const out: WaitingItem[] = [];
  const add = (key: string, label: string, count: number, href: string) => { if (count > 0) out.push({ key, label, count, href }); };
  const mine = db.applications.filter((a) => a.facilityId === facility.id && a.status !== "draft");

  if (can(db, actor, "facility.decide")) {
    add("new-applications", "New applications to review", mine.filter((a) => a.status === "submitted").length, "/applications");
    const skips = mine.filter((a) => a.status === "submitted" || a.status === "under_review")
      .reduce((n, a) => n + Object.values(a.responses).filter((r) => r.waiver && !r.waiver.decision).length, 0);
    add("skip-requests", "Skip requests to decide", skips, "/applications");
  }

  add("replies", "Replies to your requests to check", db.docRequests.filter((r) => r.facilityId === facility.id && r.status === "supplied" && r.raisedBy.accountId === actor.accountId).length, "/applications");

  const restricted: string[] = roles.filter((r) => r !== "facility_owner");
  const files = mine.reduce((n, a) => n + (a.bound?.lines ?? []).filter((l) => l.visibleToRoles.some((r) => restricted.includes(r)) && (a.responses[l.mergedKey]?.files.length ?? 0) > 0).length, 0);
  add("restricted-files", "Files only your role can open", files, "/applications");

  const toSign = db.records.filter((r) => r.facilityId === facility.id && !r.seal && r.result)
    .reduce((n, r) => n + r.requiredSignoffs.filter((s) => roles.includes(s as RoleKey) && !r.signoffs.some((x) => x.role === s)).length, 0);
  add("records-to-sign", "Records waiting for your signature", toSign, "/records");

  if (can(db, actor, "facility.review_milestone")) {
    add("milestones", "Milestone evidence to review", db.slotRequests.filter((s) => s.facilityId === facility.id && s.milestone.status === "pending").length, "/windows");
  }
  return out;
}

/** The facility overview for the person acting for it: set-up steps for an owner, and what waits for them by role. */
export function facilityOverview(db: Db, actor: ActorRef | null): FacilityOverview | null {
  if (!actor?.orgId) return null;
  const facility = facilityById(db, actor.orgId);
  if (!facility) return null;
  const roles = activeRoles(db, actor.accountId, facility.id);
  const member = db.memberships.find((m) => m.accountId === actor.accountId && m.orgId === facility.id);
  const isOwner = roles.includes("facility_owner");

  let rangeAuthority: RangeAuthorityPanel | null = null;
  if (facility.facilityKind === "proof_range" && roles.includes("range_authority")) {
    const rules = db.priorityRules.filter((r) => r.facilityId === facility.id);
    const win = db.windows.filter((w) => w.facilityId === facility.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    rangeAuthority = {
      ruleVersion: rules.reduce((v, r) => Math.max(v, r.version), 0),
      window: win ? { id: win.id, status: win.status, closesOn: win.closesOn } : null,
      nextAction: win ? WINDOW_NEXT[win.status] : "Create a window for this quarter."
    };
  }
  return {
    facility, isOwner, steps: isOwner ? ownerSteps(db, facility) : [], waiting: waitingFor(db, actor, facility, roles), rangeAuthority,
    pendingRangeAuthority: !!member?.grants.some((g) => g.role === "range_authority" && g.status === "pending_confirmation") && !roles.includes("range_authority")
  };
}
