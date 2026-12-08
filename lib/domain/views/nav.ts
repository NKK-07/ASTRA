// The navigation rail for the organisation the person is acting for (docs/plan.md 6.1, "Navigation rail").
// Items are hidden without the capability. Counts carry an accessible name, for example "Verifications, 2 need your action".
// Pages for later milestones are listed already; until they are built their links lead to the not-found page.
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg } from "../types";
import { sessionView } from "./session";

export interface NavItem {
  href: string;
  label: string;
  /** Number of things waiting for this person, when known. */
  count?: number;
  /** Spoken name of the link when there is a count. */
  countLabel?: string;
}
export interface NavGroup { label: string | null; items: NavItem[] }

const item = (href: string, label: string, count?: number, noun = "need your action"): NavItem =>
  count && count > 0 ? { href, label, count, countLabel: `${label}, ${count} ${noun}` } : { href, label };

/** Firms and facilities that wait for a platform admin, plus range-authority appointments waiting for confirmation. */
export function pendingVerificationCount(db: Db): number {
  let n = 0;
  for (const o of db.orgs) if (o.kind !== "platform" && o.verification.status === "pending") n++;
  for (const m of db.memberships) for (const g of m.grants) if (g.status === "pending_confirmation") n++;
  return n;
}

const SHARED_REFERENCE: NavItem[] = [item("/audit", "Audit log"), item("/guide", "Guide"), item("/verify", "Verify a record")];

export function navFor(db: Db, session: ActorRef | null): NavGroup[] {
  const view = sessionView(db, session);
  const cur = view?.current;
  if (!view || !cur || view.mustChangePasscode) return [];
  const actor = { accountId: view.accountId, orgId: cur.orgId };
  const group = (label: string | null, items: NavItem[]): NavGroup => ({ label, items });

  if (cur.orgKind === "platform") {
    const isAdmin = cur.roles.includes("platform_admin");
    const work: NavItem[] = [];
    if (isAdmin) {
      work.push(item("/admin", "Overview"), item("/admin/verifications", "Verifications", pendingVerificationCount(db)), item("/admin/people", "People"), item("/admin/checklist", "Platform checklist"));
    }
    if (can(db, actor, "oversight.view")) work.push(item("/ministry", "Insights"), item("/tested-products", "Tested products"), item("/windows", "Reserved windows"));
    return [group(null, work), group("Reference", SHARED_REFERENCE)];
  }

  if (cur.orgKind === "firm") {
    return [
      group(null, [
        item("/firm", "Overview"), item("/firm/profile", "Profile"), item("/firm/documents", "Documents"), item("/firm/products", "Products"),
        item("/facilities", "Find a facility"), item("/applications", "Applications"), item("/windows", "Reserved windows"),
        item("/records", "Trial records"), item("/firm/access-log", "Access log")
      ]),
      group("Reference", SHARED_REFERENCE)
    ];
  }

  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === cur.orgId);
  const proofRange = facility?.facilityKind === "proof_range";
  const work: NavItem[] = [item("/facility", "Overview"), item("/applications", "Applications")];
  if (proofRange) work.push(item("/windows", "Reserved windows"), item("/facility/rule", "Priority rule"));
  work.push(item("/records", "Trial records"));
  if (can(db, actor, "facility.edit_tests")) work.push(item("/facility/tests", "Tests"));
  work.push(item("/facility/checklist", "Checklist"));
  if (can(db, actor, "facility.edit_profile")) work.push(item("/facility/profile", "Profile"));
  if (can(db, actor, "facility.manage_staff")) work.push(item("/facility/staff", "Staff"));
  return [group(null, work), group("Reference", SHARED_REFERENCE)];
}

/**
 * The item that is "current" for a path: the one with the longest href that equals the path or is a parent of it, so
 * "/facility/tests" highlights Tests, not Overview.
 */
export function activeHref(groups: NavGroup[], pathname: string): string | null {
  let best: string | null = null;
  for (const g of groups) {
    for (const it of g.items) {
      if ((pathname === it.href || pathname.startsWith(`${it.href}/`)) && (!best || it.href.length > best.length)) best = it.href;
    }
  }
  return best;
}
