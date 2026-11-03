// The facilities a firm can find (docs/plan.md 5.4, 6.1 "/facilities", M2-15). Pure.
// A facility is listed only when a platform admin has verified it and it has at least one active test: pending and rejected
// facilities are never shown to firms, and neither is one a firm could not apply to.
import { FACILITY_KINDS, OWNING_BODIES } from "../../core/reference";
import { norm } from "../../core/norm";
import type { SearchableFacility } from "../../core/search";
import { can } from "../permissions";
import { signoffLabel } from "./facility";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, FacilityTest, Id } from "../types";

export interface DirectoryFacility {
  id: Id; name: string;
  owningBody: string; kind: string;
  city: string; state: string;
}

const owningBodyLabel = (f: FacilityOrg): string =>
  f.owningBody === "Other" && f.owningBodyOther ? f.owningBodyOther : OWNING_BODIES.find((b) => b.id === f.owningBody)?.label ?? f.owningBody;
const kindLabel = (f: FacilityOrg): string => FACILITY_KINDS.find((k) => k.id === f.facilityKind)?.label ?? f.facilityKind;

const facilitiesOf = (db: Db): FacilityOrg[] => db.orgs.filter((o): o is FacilityOrg => o.kind === "facility");
const activeTests = (db: Db, facilityId: Id): FacilityTest[] => db.facilityTests.filter((t) => t.facilityId === facilityId && t.active);

/** Facilities a platform admin has verified, by name. Pending and rejected facilities are never listed to firms. */
export function verifiedFacilities(db: Db): DirectoryFacility[] {
  return facilitiesOf(db)
    .filter((o) => o.verification.status === "verified")
    .map((f) => ({ id: f.id, name: f.name, owningBody: owningBodyLabel(f), kind: kindLabel(f), city: f.location.city, state: f.location.state }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Verified facilities that also have at least one active test: the ones a firm can apply to. */
export function facilitiesAcceptingApplications(db: Db): DirectoryFacility[] {
  const withTests = new Set(db.facilityTests.filter((t) => t.active).map((t) => t.facilityId));
  return verifiedFacilities(db).filter((f) => withTests.has(f.id));
}

// ---------- the list page ----------

export interface DirectoryEntry extends SearchableFacility {
  /** Names of the active tests, in the order the facility entered them. */
  testNames: string[];
}

/** What `/facilities` searches: every facility a firm can apply to, with its active tests. */
export function directoryEntries(db: Db): DirectoryEntry[] {
  const ids = new Set(facilitiesAcceptingApplications(db).map((f) => f.id));
  return facilitiesOf(db).filter((f) => ids.has(f.id)).map((f) => {
    const tests = activeTests(db, f.id);
    return {
      id: f.id, name: f.name,
      owningBody: owningBodyLabel(f), owningBodyId: f.owningBody,
      kind: kindLabel(f), kindId: f.facilityKind,
      city: f.location.city, state: f.location.state,
      description: f.description,
      tests: tests.map((t) => ({ name: t.name, family: t.family, standards: t.standards })),
      testNames: tests.map((t) => t.name)
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export interface DirectoryFilterOptions {
  kinds: { id: string; label: string }[];
  owningBodies: { id: string; label: string }[];
  /** Test families (as stored, already normalised) found at the listed facilities. */
  families: string[];
}

/** The choices for the filters: only values at least one listed facility has, so no filter can lead to an empty list by itself. */
export function filterOptions(entries: DirectoryEntry[]): DirectoryFilterOptions {
  const kinds = new Map<string, string>();
  const bodies = new Map<string, string>();
  const families = new Set<string>();
  for (const e of entries) {
    kinds.set(e.kindId, e.kind);
    bodies.set(e.owningBodyId, e.owningBody);
    for (const t of e.tests) if (norm(t.family)) families.add(norm(t.family));
  }
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
  return {
    kinds: [...kinds].map(([id, label]) => ({ id, label })).sort(byLabel),
    owningBodies: [...bodies].map(([id, label]) => ({ id, label })).sort(byLabel),
    families: [...families].sort()
  };
}

// ---------- the facility page ----------

export interface FacilityPage {
  id: Id; name: string;
  owningBody: string; kind: string; kindId: FacilityOrg["facilityKind"];
  location: FacilityOrg["location"];
  description: string; excludedItems: string; safetyLimits: string;
  numericLimits: FacilityOrg["numericLimits"];
  nodalOfficer: FacilityOrg["nodalOfficer"];
  tests: { id: Id; name: string; family: string; standards: string[]; trialHours: number; setupHours: number; signoffs: string[]; acceptanceCriterion: string | null }[];
}

export type FacilityPageResult =
  | { status: "unavailable" }
  | {
      status: "ok";
      /** True for a member of this facility looking at a page firms cannot see yet. */
      preview: boolean;
      /** Show “Start an application”: a firm admin looking at a facility that accepts applications. */
      canStartApplication: boolean;
      facility: FacilityPage;
    };

const isMemberOf = (db: Db, viewer: ActorRef | null | undefined, facilityId: Id): boolean =>
  !!viewer && viewer.orgId === facilityId && db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === facilityId);

/**
 * The page for one facility. Anyone signed in sees a facility that is verified and has an active test. Members of a facility see
 * their own facility before that, as a preview. Everyone else gets “unavailable”, whatever the reason, so the page does not
 * tell a visitor that a pending or rejected facility exists.
 */
export function facilityPage(db: Db, viewer: ActorRef | null | undefined, id: Id): FacilityPageResult {
  const f = facilitiesOf(db).find((o) => o.id === id);
  if (!f) return { status: "unavailable" };
  const tests = activeTests(db, id);
  const accepting = f.verification.status === "verified" && tests.length > 0;
  if (!accepting && !isMemberOf(db, viewer, id)) return { status: "unavailable" };
  return {
    status: "ok",
    preview: !accepting,
    canStartApplication: accepting && !!viewer && can(db, viewer, "firm.apply"),
    facility: {
      id: f.id, name: f.name, owningBody: owningBodyLabel(f), kind: kindLabel(f), kindId: f.facilityKind, location: f.location,
      description: f.description, excludedItems: f.excludedItems, safetyLimits: f.safetyLimits,
      numericLimits: f.numericLimits, nodalOfficer: f.nodalOfficer,
      tests: tests.map((t) => ({
        id: t.id, name: t.name, family: t.family, standards: t.standards, trialHours: t.trialHours, setupHours: t.setupHours,
        signoffs: t.signoffRoles.map((r) => signoffLabel(f, r)), acceptanceCriterion: t.acceptanceCriterion ?? null
      }))
    }
  };
}
