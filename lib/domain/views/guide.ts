// The walk-through guide (docs/plan.md 6.1, section 8, CEO-2): twelve stages from "platform set up" to "MoD sees demand".
// Each stage is "Done", "Next" or "Not yet", says who acts next (by role and by the names registered in this browser) and
// links to the page where they do it. Everything is computed from data; the guide creates none. Readable signed out.
//
// A stage is "Done" when the data shows it, "Next" for the first stage that is not done, and "Not yet" for the rest.
import { roleLabel } from "../roles";
import type { Db, FacilityOrg, FirmOrg, Id, SignoffRole } from "../types";
import { appliedRun } from "./ministry";
import { missingSignoffs } from "./records";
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

// Staff of a facility who hold any of these roles, by registered name: "Operator One or Safety One of Proof Range A".
function staffOf(db: Db, f: FacilityOrg, roles: string[]): string {
  const names: string[] = [];
  for (const r of roles) for (const n of namesWithRole(db, f.id, r)) if (!names.includes(n)) names.push(n);
  return names.length ? `${list(names)} of ${f.name}` : `Staff of ${f.name}`;
}
const ASK_ROLES = ["operator", "safety_officer", "range_officer", "qa_liaison", "facility_owner"];
const DECIDE_ROLES = ["operator", "facility_owner"];
const SEAL_ROLES = ["operator", "range_officer", "facility_owner"];
const RESULT_ROLES = ["operator", "range_officer"];
const RECORD_ROLES = ["operator", "range_officer", "facility_owner"];

// Every record, request and window belongs to an organisation that exists (validateDb), so these lookups do not fail.
const facilityOfId = (db: Db, id: Id): FacilityOrg => facilities(db).find((f) => f.id === id)!;
const firmOfId = (db: Db, id: Id): FirmOrg => firms(db).find((f) => f.id === id)!;
const proofRanges = (db: Db): FacilityOrg[] => facilities(db).filter((f) => f.verification.status === "verified" && f.facilityKind === "proof_range");
const rangeAuthorityOf = (db: Db, f: FacilityOrg): string => {
  const names = namesWithRole(db, f.id, "range_authority");
  return names.length ? `Range authority ${list(names)} of ${f.name}` : `The range authority of ${f.name}`;
};


// ---------- the stages ----------

interface Evaluation { done: boolean; actor: string; detail: string; link: GuideLink | null }
interface StageDef {
  n: number;
  title: string;
  /** Who acts at this stage when nobody is registered for it yet (and the title of the role in general). */
  roleHint: string;
  evaluate: (db: Db) => Evaluation;
}

const STAGES: StageDef[] = [
  {
    n: 1, title: "The platform is set up", roleHint: "Whoever sets up this browser, as the first platform admin",
    evaluate: (db) => {
      if (!platformIsSetUp(db)) return { done: false, actor: "Whoever sets up this browser, as the first platform admin", detail: "Nothing has been set up in this browser yet.", link: { href: "/setup", label: "Set up the platform" } };
      const p = platformOrg(db);
      return { done: true, actor: platformAdmins(db), detail: p ? `${p.name} is set up.` : "", link: { href: "/admin", label: "Open the admin overview" } };
    }
  },
  {
    n: 2, title: "A MoD oversight account exists", roleHint: "A platform admin",
    evaluate: (db) => {
      const p = platformOrg(db);
      const names = p ? namesWithRole(db, p.id, "mod_oversight") : [];
      const link = { href: "/admin/people", label: "Add a MoD oversight account" };
      if (names.length) return { done: true, actor: `MoD oversight ${list(names)}`, detail: `${names.length} oversight account${names.length === 1 ? "" : "s"}.`, link };
      return { done: false, actor: platformAdmins(db), detail: "No MoD oversight account yet.", link };
    }
  },
  {
    n: 3, title: "A facility is registered and verified", roleHint: "A facility owner registers; a platform admin verifies",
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
    n: 4, title: "Staff and a confirmed range authority", roleHint: "The facility owner adds staff; a platform admin confirms the range authority",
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
    n: 5, title: "Tests and a published checklist", roleHint: "The facility owner",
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
    n: 6, title: "A firm is verified and has a product", roleHint: "A firm admin registers; a platform admin verifies",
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
  },

  // ---------- stages 7 to 12: application, requests, approval, window, record, demand ----------

  {
    n: 7, title: "An application is submitted", roleHint: "The firm admin",
    evaluate: (db) => {
      const sent = db.applications.find((a) => a.submittedAt);
      if (sent) return { done: true, actor: firmAdminsOf(db, firmOfId(db, sent.firmId)), detail: `${sent.id} was submitted to ${facilityOfId(db, sent.facilityId)?.name ?? "a facility"}.`, link: { href: "/applications", label: "Open applications" } };
      const draft = db.applications.find((a) => a.status === "draft");
      // A draft does not exist for anyone but its firm (plan 3.4, 4.2); this page is readable signed out and by every facility, so it names nothing about it.
      if (draft) return { done: false, actor: "A firm admin", detail: "An application is being prepared but has not been submitted.", link: { href: "/applications", label: "Open applications" } };
      const firm = firms(db).find((f) => f.verification.status === "verified" && db.products.some((p) => p.firmId === f.id && !p.archived));
      return { done: false, actor: firm ? firmAdminsOf(db, firm) : "A firm admin", detail: "No application has been submitted.", link: { href: "/facilities", label: "Find a facility" } };
    }
  },
  {
    n: 8, title: "A request is raised and answered", roleHint: "Facility staff ask; the firm answers",
    evaluate: (db) => {
      const answered = db.docRequests.find((r) => r.status === "supplied" || r.status === "waived");
      if (answered) {
        return { done: true, actor: firmAdminsOf(db, firmOfId(db, answered.firmId)), detail: `${answered.id} on ${answered.applicationId} was ${answered.status === "supplied" ? "answered" : "skipped by the facility"}.`, link: { href: `/applications/${answered.applicationId}`, label: "Open the application" } };
      }
      const open = db.docRequests.find((r) => r.status === "open");
      if (open) return { done: false, actor: firmAdminsOf(db, firmOfId(db, open.firmId)), detail: `${open.id} is waiting for the firm's answer.`, link: { href: `/applications/${open.applicationId}`, label: "Answer the request" } };
      const waiting = db.applications.find((a) => a.status === "submitted" || a.status === "under_review");
      if (waiting) return { done: false, actor: staffOf(db, facilityOfId(db, waiting.facilityId), ASK_ROLES), detail: `${waiting.id} is waiting for review. Staff can ask the firm for a document.`, link: { href: `/applications/${waiting.id}`, label: "Review the application" } };
      return { done: false, actor: "Facility staff, once an application is submitted", detail: "No request has been raised.", link: { href: "/applications", label: "Open applications" } };
    }
  },
  {
    n: 9, title: "The application is approved", roleHint: "The facility owner or operator",
    evaluate: (db) => {
      const approved = db.applications.find((a) => a.status === "approved" || a.status === "completed");
      if (approved) return { done: true, actor: staffOf(db, facilityOfId(db, approved.facilityId), DECIDE_ROLES), detail: `${approved.id} was approved.`, link: { href: `/applications/${approved.id}`, label: "Open the application" } };
      const waiting = db.applications.find((a) => a.status === "submitted" || a.status === "under_review");
      if (waiting) return { done: false, actor: staffOf(db, facilityOfId(db, waiting.facilityId), DECIDE_ROLES), detail: `${waiting.id} is waiting for a decision.`, link: { href: `/applications/${waiting.id}`, label: "Decide the application" } };
      const rejected = db.applications.find((a) => a.status === "rejected");
      if (rejected) return { done: false, actor: firmAdminsOf(db, firmOfId(db, rejected.firmId)), detail: `${rejected.id} was rejected. The firm can apply again.`, link: { href: "/facilities", label: "Find a facility" } };
      return { done: false, actor: "The facility owner or an operator, once an application is submitted", detail: "No application has been approved.", link: { href: "/applications", label: "Open applications" } };
    }
  },
  {
    n: 10, title: "A reserved window is published", roleHint: "The range authority",
    evaluate: (db) => {
      const published = db.windows.find((w) => w.status === "published");
      if (published) {
        const f = facilityOfId(db, published.facilityId);
        return { done: true, actor: rangeAuthorityOf(db, f), detail: `${published.id} at ${f.name} is published for ${published.quarter}.`, link: { href: `/windows/${published.id}`, label: "Open the window" } };
      }
      const win = db.windows[db.windows.length - 1];
      if (win) {
        const next: Record<string, string> = { draft: "Open it for requests.", open: "Firms can ask for slots. Close it on its closing date.", closed: "Run the allocation.", proposed: "Check the allocation, then publish it." };
        return { done: false, actor: rangeAuthorityOf(db, facilityOfId(db, win.facilityId)), detail: `${win.id} is ${win.status}. ${next[win.status] ?? ""}`.trim(), link: { href: `/windows/${win.id}`, label: "Open the window" } };
      }
      const proof = proofRanges(db).find((f) => raGrants(db, f, "active").length > 0);
      if (proof) return { done: false, actor: rangeAuthorityOf(db, proof), detail: `${proof.name} has no reserved window yet.`, link: { href: "/windows", label: "Create a window" } };
      return { done: false, actor: "The range authority of a verified proof range", detail: "No reserved window exists.", link: { href: "/windows", label: "Open reserved windows" } };
    }
  },
  {
    n: 11, title: "A trial record is sealed and verified", roleHint: "Range staff and the firm",
    evaluate: (db) => {
      const open = (id: Id, label: string): GuideLink => ({ href: `/records/${id}`, label });
      const verified = db.records.find((r) => r.seal && r.verifications.some((v) => v.status === "valid"));
      if (verified) return { done: true, actor: staffOf(db, facilityOfId(db, verified.facilityId), SEAL_ROLES), detail: `${verified.id} is sealed and verified.`, link: open(verified.id, "Open the record") };
      const sealed = db.records.find((r) => r.seal);
      if (sealed) return { done: false, actor: staffOf(db, facilityOfId(db, sealed.facilityId), SEAL_ROLES), detail: `${sealed.id} is sealed but has not been verified as valid yet.`, link: open(sealed.id, "Verify the record") };
      const rec = db.records[0];
      if (rec) {
        const f = facilityOfId(db, rec.facilityId);
        if (!rec.result) return { done: false, actor: staffOf(db, f, RESULT_ROLES), detail: `${rec.id} has no result yet.`, link: open(rec.id, "Enter the result") };
        const missing = missingSignoffs(rec);
        if (missing.length) {
          const who = (role: SignoffRole): string => role === "firm_representative"
            ? firmAdminsOf(db, firmOfId(db, rec.firmId))
            : `${roleLabel(role, f.customRoles)} ${list(namesWithRole(db, f.id, role)) || `at ${f.name}`}`;
          return { done: false, actor: missing.map(who).join("; "), detail: `${rec.id} has ${rec.signoffs.length} of ${rec.requiredSignoffs.length} sign-offs.`, link: open(rec.id, "Sign the record") };
        }
        return { done: false, actor: staffOf(db, f, SEAL_ROLES), detail: `${rec.id} is ready to seal.`, link: open(rec.id, "Seal the record") };
      }
      const placed = db.windows.find((w) => w.status === "published");
      if (placed) return { done: false, actor: staffOf(db, facilityOfId(db, placed.facilityId), RECORD_ROLES), detail: `${placed.id} is published. Open a trial record from a placement.`, link: { href: `/windows/${placed.id}`, label: "Open the window" } };
      return { done: false, actor: "Range staff, once a window is published", detail: "No trial record exists.", link: { href: "/records", label: "Open trial records" } };
    }
  },
  {
    n: 12, title: "MoD sees real demand", roleHint: "MoD oversight",
    evaluate: (db) => {
      const platform = platformOrg(db);
      const oversight = platform ? namesWithRole(db, platform.id, "mod_oversight") : [];
      const proofIds = new Set(proofRanges(db).map((f) => f.id));
      const demanded = db.windows.filter((w) => proofIds.has(w.facilityId) && db.slotRequests.some((s) => s.windowId === w.id));
      const allocated = demanded.find((w) => appliedRun(w).state !== "not_allocated");
      if (allocated) {
        const n = db.slotRequests.filter((s) => s.windowId === allocated.id).length;
        return { done: true, actor: oversight.length ? `MoD oversight ${list(oversight)}` : platformAdmins(db), detail: `${allocated.id} has ${n} slot request${n === 1 ? "" : "s"} and an allocation.`, link: { href: "/ministry", label: "Open insights" } };
      }
      if (demanded.length) return { done: false, actor: rangeAuthorityOf(db, facilityOfId(db, demanded[0].facilityId)), detail: `${demanded[0].id} has slot requests but no allocation yet.`, link: { href: `/windows/${demanded[0].id}`, label: "Run the allocation" } };
      return { done: false, actor: "A firm admin, who asks for a slot in an open window", detail: "No slot has been requested in a reserved window.", link: { href: "/windows", label: "Open reserved windows" } };
    }
  }
];

export const GUIDE_STAGE_COUNT = 12;

/** The twelve stages in order. The first stage that is not done is "Next"; the not-done stages after it are "Not yet". */
export function guideStages(db: Db): GuideStage[] {
  const evaluated = STAGES.map((d) => ({ d, e: d.evaluate(db) }));
  const nextIndex = evaluated.findIndex((x) => !x.e.done);
  return evaluated.map(({ d, e }, i): GuideStage => ({
    n: d.n, title: d.title, state: e.done ? "done" : i === nextIndex ? "next" : "not_yet", actor: e.actor || d.roleHint, detail: e.detail, link: e.link
  }));
}
