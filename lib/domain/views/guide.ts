// The walk-through guide (docs/plan.md 6.1, section 8, CEO-2): twelve stages from "platform set up" to "MoD sees demand".
// Each stage is "Done", "Next" or "Not yet", says who acts next (by role and by the names registered in this browser) and
// links to the page where they do it. Everything is computed from data; the guide creates none. Readable signed out.
//
// Stages 1 to 6 are computed now (M2-16). Stages 7 to 12 are listed with "Not yet" until a later task computes them:
// see LATER_STAGES at the bottom of this file, which says exactly where each one is filled in.
import type { Db, FacilityOrg, FirmOrg, Id } from "../types";
import { platformIsSetUp } from "./session";

export type GuideState = "done" | "next" | "not_yet";
export interface GuideLink { href: string; label: string }
export interface GuideStage {
  n: number;
  title: string;
  state: GuideState;
  /** Who acts next, by role and registered name ("Platform admin Admin One"). For a done stage, who did it. */
  actor: string;
  /** One sentence of what the data shows, for example "Proof Range A is verified." Empty when there is nothing to say. */
  detail: string;
  link: GuideLink | null;
}

// ---------- small helpers over the data ----------

const list = (names: string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);

/** Names of the people who hold `role` (active) in an organisation, in the order they joined. */
export function namesWithRole(db: Db, orgId: Id, role: string): string[] {
  const out: string[] = [];
  for (const m of db.memberships) {
    if (m.orgId !== orgId || !m.grants.some((g) => g.role === role && g.status === "active")) continue;
    const a = db.accounts.find((x) => x.id === m.accountId);
    if (a && !a.disabled && !out.includes(a.name)) out.push(a.name);
  }
  return out;
}

const platformOrg = (db: Db) => db.orgs.find((o) => o.kind === "platform");
const facilities = (db: Db): FacilityOrg[] => db.orgs.filter((o): o is FacilityOrg => o.kind === "facility");
const firms = (db: Db): FirmOrg[] => db.orgs.filter((o): o is FirmOrg => o.kind === "firm");

/** "Platform admin Admin One or Admin Two", or a fallback when nobody holds the role. */
function platformAdmins(db: Db): string {
  const p = platformOrg(db);
  const names = p ? namesWithRole(db, p.id, "platform_admin") : [];
  return names.length ? `Platform admin ${list(names)}` : "A platform admin";
}
const ownersOf = (db: Db, f: FacilityOrg): string => {
  const names = namesWithRole(db, f.id, "facility_owner");
  return names.length ? `Facility owner ${list(names)} of ${f.name}` : `The owner of ${f.name}`;
};
const firmAdminsOf = (db: Db, f: FirmOrg): string => {
  const names = namesWithRole(db, f.id, "firm_admin");
  return names.length ? `Firm admin ${list(names)} of ${f.name}` : `The firm admin of ${f.name}`;
};

const hasActiveTest = (db: Db, f: FacilityOrg): boolean => db.facilityTests.some((t) => t.facilityId === f.id && t.active);
const hasPublishedChecklist = (db: Db, f: FacilityOrg): boolean => db.checklistLayers.some((l) => l.kind === "facility" && l.facilityId === f.id && l.versions.length > 0);
const raGrants = (db: Db, f: FacilityOrg, status: "active" | "pending_confirmation") =>
  db.memberships.filter((m) => m.orgId === f.id && m.grants.some((g) => g.role === "range_authority" && g.status === status));

const nameOfAccount = (db: Db, id: Id): string => db.accounts.find((a) => a.id === id)?.name ?? "someone";

// ---------- the stages ----------

interface Evaluation { done: boolean; actor: string; detail: string; link: GuideLink | null }
interface StageDef {
  n: number;
  title: string;
  /** False until a later task computes the stage; such a stage is always "Not yet". */
  computed: boolean;
  /** Who acts at this stage when nothing is registered yet (and the title of the role in general). */
  roleHint: string;
  evaluate: (db: Db) => Evaluation;
}

const NOT_COMPUTED = (link: GuideLink | null) => (): Evaluation => ({ done: false, actor: "", detail: "", link });

const EARLY_STAGES: StageDef[] = [
  {
    n: 1, title: "The platform is set up", computed: true, roleHint: "Whoever sets up this browser, as the first platform admin",
    evaluate: (db) => {
      if (!platformIsSetUp(db)) return { done: false, actor: "Whoever sets up this browser, as the first platform admin", detail: "Nothing has been set up in this browser yet.", link: { href: "/setup", label: "Set up the platform" } };
      const p = platformOrg(db);
      return { done: true, actor: platformAdmins(db), detail: p ? `${p.name} is set up.` : "", link: { href: "/admin", label: "Open the admin overview" } };
    }
  },
  {
    n: 2, title: "A MoD oversight account exists", computed: true, roleHint: "A platform admin",
    evaluate: (db) => {
      const p = platformOrg(db);
      const names = p ? namesWithRole(db, p.id, "mod_oversight") : [];
      const link = { href: "/admin/people", label: "Add a MoD oversight account" };
      if (names.length) return { done: true, actor: `MoD oversight ${list(names)}`, detail: `${names.length} oversight account${names.length === 1 ? "" : "s"}.`, link };
      return { done: false, actor: platformAdmins(db), detail: "No MoD oversight account yet.", link };
    }
  },
  {
    n: 3, title: "A facility is registered and verified", computed: true, roleHint: "A facility owner registers; a platform admin verifies",
    evaluate: (db) => {
      const all = facilities(db);
      const verified = all.filter((f) => f.verification.status === "verified");
      if (verified.length) {
        const f = verified.find((x) => x.facilityKind === "proof_range") ?? verified[0];
        return { done: true, actor: ownersOf(db, f), detail: `${f.name} is verified.`, link: { href: "/admin/verifications", label: "See verifications" } };
      }
      const pending = all.find((f) => f.verification.status === "pending");
      if (pending) return { done: false, actor: platformAdmins(db), detail: `${pending.name} is waiting for verification.`, link: { href: "/admin/verifications", label: "Verify the facility" } };
      const rejected = all.find((f) => f.verification.status === "rejected");
      if (rejected) return { done: false, actor: ownersOf(db, rejected), detail: `${rejected.name} was rejected. Fix what the reason says and resubmit.`, link: { href: "/facility", label: "Open the facility overview" } };
      return { done: false, actor: "A facility owner, who registers a facility", detail: "No facility has registered.", link: { href: "/register/facility", label: "Register a facility" } };
    }
  },
  {
    n: 4, title: "Staff and a confirmed range authority", computed: true, roleHint: "The facility owner adds staff; a platform admin confirms the range authority",
    evaluate: (db) => {
      const proof = facilities(db).filter((f) => f.verification.status === "verified" && f.facilityKind === "proof_range");
      for (const f of proof) {
        const active = raGrants(db, f, "active");
        if (active.length) {
          const ra = nameOfAccount(db, active[0].accountId);
          const staff = db.memberships.filter((m) => m.orgId === f.id).length - 1;
          return { done: true, actor: `Range authority ${ra}`, detail: `${f.name} has ${staff} other staff account${staff === 1 ? "" : "s"} and a confirmed range authority.`, link: { href: "/admin/verifications", label: "See appointments" } };
        }
      }
      for (const f of proof) {
        const waiting = raGrants(db, f, "pending_confirmation");
        if (waiting.length) return { done: false, actor: platformAdmins(db), detail: `${nameOfAccount(db, waiting[0].accountId)}'s appointment as range authority at ${f.name} is waiting for confirmation.`, link: { href: "/admin/verifications", label: "Confirm the appointment" } };
      }
      if (proof.length) return { done: false, actor: ownersOf(db, proof[0]), detail: `${proof[0].name} has no range authority yet.`, link: { href: "/facility/staff", label: "Add staff and appoint a range authority" } };
      const any = facilities(db);
      return { done: false, actor: any.length ? "A platform admin verifies the proof range first" : "A facility owner", detail: "A range authority is appointed at a verified proof range.", link: { href: any.length ? "/admin/verifications" : "/register/facility", label: any.length ? "See verifications" : "Register a facility" } };
    }
  },
  {
    n: 5, title: "Tests and a published checklist", computed: true, roleHint: "The facility owner",
    evaluate: (db) => {
      const verified = facilities(db).filter((f) => f.verification.status === "verified");
      const ready = verified.find((f) => hasActiveTest(db, f) && hasPublishedChecklist(db, f));
      if (ready) {
        const n = db.facilityTests.filter((t) => t.facilityId === ready.id && t.active).length;
        return { done: true, actor: ownersOf(db, ready), detail: `${ready.name} has ${n} test${n === 1 ? "" : "s"} and a published checklist.`, link: { href: "/facilities", label: "Find a facility" } };
      }
      const f = verified.find((x) => x.facilityKind === "proof_range") ?? verified[0];
      if (!f) return { done: false, actor: "A facility owner, once the facility is verified", detail: "No verified facility yet.", link: { href: "/facility", label: "Open the facility overview" } };
      if (!hasActiveTest(db, f)) return { done: false, actor: ownersOf(db, f), detail: `${f.name} has no tests yet.`, link: { href: "/facility/tests", label: "Add a test" } };
      return { done: false, actor: ownersOf(db, f), detail: `${f.name} has not published a checklist yet.`, link: { href: "/facility/checklist", label: "Publish the checklist" } };
    }
  },
  {
    n: 6, title: "A firm is verified and has a product", computed: true, roleHint: "A firm admin registers; a platform admin verifies",
    evaluate: (db) => {
      const all = firms(db);
      const verified = all.filter((f) => f.verification.status === "verified");
      const ready = verified.find((f) => db.products.some((p) => p.firmId === f.id && !p.archived));
      if (ready) {
        const n = db.products.filter((p) => p.firmId === ready.id && !p.archived).length;
        return { done: true, actor: firmAdminsOf(db, ready), detail: `${ready.name} is verified and has ${n} product${n === 1 ? "" : "s"}.`, link: { href: "/firm/products", label: "See products" } };
      }
      if (verified.length) return { done: false, actor: firmAdminsOf(db, verified[0]), detail: `${verified[0].name} is verified but has no product.`, link: { href: "/firm/products", label: "Add a product" } };
      const pending = all.find((f) => f.verification.status === "pending");
      if (pending) return { done: false, actor: platformAdmins(db), detail: `${pending.name} is waiting for verification.`, link: { href: "/admin/verifications", label: "Verify the firm" } };
      const rejected = all.find((f) => f.verification.status === "rejected");
      if (rejected) return { done: false, actor: firmAdminsOf(db, rejected), detail: `${rejected.name} was rejected. Fix what the reason says and resubmit.`, link: { href: "/firm", label: "Open the firm overview" } };
      return { done: false, actor: "A firm admin, who registers a firm", detail: "No firm has registered.", link: { href: "/register/firm", label: "Register a firm" } };
    }
  }
];

// ===========================================================================================================
// LATER_STAGES: the place where later tasks compute stages 7 to 12.
//
// Each entry below is "Not yet" today (`computed: false`). To compute one, set `computed: true` and replace its
// `evaluate` with a function of the database that returns { done, actor, detail, link } like the stages above:
//   7  application submitted             M3-11   (an application with status other than draft)
//   8  request raised and answered       M3-11   (a document request with status supplied or waived)
//   9  application approved              M3-11   (an application approved or completed)
//   10 window published                  M4-12   (a window with status published)
//   11 record sealed and verified        M4-12   (a sealed record that has been verified)
//   12 MoD shows demand                  M4-12   (a published or proposed allocation visible in the ministry aggregates)
// `roleHint` is what the page says about who acts while the stage is not computed. Keep the numbers and titles.
// ===========================================================================================================
const LATER_STAGES: StageDef[] = [
  { n: 7, title: "An application is submitted", computed: false, roleHint: "The firm admin", evaluate: NOT_COMPUTED({ href: "/facilities", label: "Find a facility" }) },
  { n: 8, title: "A request is raised and answered", computed: false, roleHint: "Facility staff ask; the firm answers", evaluate: NOT_COMPUTED({ href: "/applications", label: "Open applications" }) },
  { n: 9, title: "The application is approved", computed: false, roleHint: "The facility owner or operator", evaluate: NOT_COMPUTED({ href: "/applications", label: "Open applications" }) },
  { n: 10, title: "A reserved window is published", computed: false, roleHint: "The range authority", evaluate: NOT_COMPUTED({ href: "/windows", label: "Open reserved windows" }) },
  { n: 11, title: "A trial record is sealed and verified", computed: false, roleHint: "Range staff and the firm", evaluate: NOT_COMPUTED({ href: "/records", label: "Open trial records" }) },
  { n: 12, title: "MoD sees real demand", computed: false, roleHint: "MoD oversight", evaluate: NOT_COMPUTED({ href: "/ministry", label: "Open insights" }) }
];

export const GUIDE_STAGE_COUNT = 12;

/** The twelve stages in order. The first computed stage that is not done is "Next"; stages not yet computed are "Not yet". */
export function guideStages(db: Db): GuideStage[] {
  const defs = [...EARLY_STAGES, ...LATER_STAGES];
  const evaluated = defs.map((d) => ({ d, e: d.computed ? d.evaluate(db) : null }));
  const nextIndex = evaluated.findIndex((x) => x.d.computed && !x.e!.done);
  return evaluated.map(({ d, e }, i): GuideStage => {
    if (!d.computed || !e) {
      return { n: d.n, title: d.title, state: "not_yet", actor: d.roleHint, detail: "", link: d.evaluate(db).link };
    }
    return { n: d.n, title: d.title, state: e.done ? "done" : i === nextIndex ? "next" : "not_yet", actor: e.actor || d.roleHint, detail: e.detail, link: e.link };
  });
}
