// Who may open which stored file (docs/plan.md 4.2 and 4.3). Pure. M2-02 holds the registration-evidence rule; the
// visibility tiers for applications, requests and trial records arrive with M3 (canOpenLineFiles and the others).
import type { MergedLine, Stage } from "../core/checklist";
import { can } from "./permissions";
import { roleLabel } from "./roles";
import { activeRoles, type ActorRef } from "./stamp";
import type { Account, Application, Db, DocumentRequest, FacilityOrg, FacilityRole, FirmOrg, Id, Org, TrialRecord } from "./types";

/** The signed-in account, the organisation it acts for, and at least one active role there. Null for anything else. */
export function acting(db: Db, viewer: ActorRef | null | undefined): { account: Account; org: Org } | null {
  if (!viewer || !viewer.orgId) return null;
  const account = db.accounts.find((a) => a.id === viewer.accountId);
  const org = db.orgs.find((o) => o.id === viewer.orgId);
  if (!account || account.disabled || account.mustChangePasscode || !org) return null;
  if (activeRoles(db, account.id, org.id).length === 0) return null;
  return { account, org };
}

export type EvidenceViewer = "platform_admin" | "firm_member";

/**
 * Who opens a firm's registration evidence: a platform admin (logged in the firm's access log) or a member of the firm
 * itself (not logged). Returns which of the two the viewer is, or null when the viewer may not open it.
 */
export function registrationEvidenceViewer(db: Db, viewer: ActorRef | null | undefined, firmId: Id): EvidenceViewer | null {
  const a = acting(db, viewer);
  if (!a) return null;
  if (a.org.kind === "firm" && a.org.id === firmId) return "firm_member";
  if (a.org.kind === "platform" && can(db, viewer, "platform.verify_orgs")) return "platform_admin";
  return null;
}

export const canOpenRegistrationEvidence = (db: Db, viewer: ActorRef | null | undefined, firmId: Id): boolean =>
  registrationEvidenceViewer(db, viewer, firmId) !== null;

/** The registration evidence files of a firm, through the ids stored on the firm. */
export function registrationEvidenceDocs(db: Db, firm: FirmOrg) {
  return firm.evidenceDocIds.map((id) => db.firmDocuments.find((d) => d.id === id && d.firmId === firm.id)).filter((d) => !!d);
}

// ---------- visibility tiers for applications (docs/plan.md 4.2) ----------
//
//   Tier  Reached when                      Facility staff can see
//   0     status "draft"                    nothing: the application does not exist for them
//   1     "submitted" or later              firm, product, scheme and test snapshots, answers, files on apply-stage
//                                           lines and on document requests
//   2     "approved" or "completed"         plus files on after_approval and before_trial lines
//   3     a trial record exists             plus files on after_trial lines and the trial records
//
// On top of tiers, a line or request can be limited to some facility roles; the facility owner always passes.
// A facility never reaches another facility's applications: every check starts from app.facilityId === the viewer's org.

export type OpenDecision = { ok: true } | { ok: false; reason: string };

export function applicationTier(db: Db, app: Pick<Application, "id" | "status">): 0 | 1 | 2 | 3 {
  if (app.status === "draft") return 0;
  if (db.records.some((r) => r.applicationId === app.id)) return 3;
  if (app.status === "approved" || app.status === "completed") return 2;
  return 1;
}

/** The lowest tier at which the facility can open files on a line of this stage. */
export const STAGE_MIN_TIER: Record<Stage, 1 | 2 | 3> = { apply: 1, after_approval: 2, before_trial: 2, after_trial: 3 };

const NO_ACCESS = "You cannot open this file.";
const TIER_REASON: Record<2 | 3, string> = {
  2: "These files can be opened once the application is approved.",
  3: "These files can be opened once a trial record exists."
};

const isFirmMember = (db: Db, viewer: ActorRef | null | undefined, firmId: Id): boolean => {
  const a = acting(db, viewer);
  return !!a && a.org.kind === "firm" && a.org.id === firmId;
};

/** The viewer's active roles when they act for this facility; null for anyone else. */
function facilityRolesOf(db: Db, viewer: ActorRef | null | undefined, facilityId: Id): { roles: string[]; facility: FacilityOrg } | null {
  const a = acting(db, viewer);
  if (!a || a.org.kind !== "facility" || a.org.id !== facilityId) return null;
  return { roles: activeRoles(db, a.account.id, a.org.id), facility: a.org };
}

/** Members of the firm that owns the application; active members of its facility once it is at tier 1 or higher. */
export function canSeeApplication(db: Db, viewer: ActorRef | null | undefined, app: Pick<Application, "id" | "status" | "firmId" | "facilityId">): boolean {
  if (isFirmMember(db, viewer, app.firmId)) return true;
  return !!facilityRolesOf(db, viewer, app.facilityId) && applicationTier(db, app) >= 1;
}

function roleGate(roles: string[], facility: FacilityOrg, allowed: readonly FacilityRole[]): OpenDecision {
  if (allowed.length === 0 || roles.includes("facility_owner") || allowed.some((r) => roles.includes(r))) return { ok: true };
  return { ok: false, reason: `Restricted to: ${allowed.map((r) => roleLabel(r, facility.customRoles)).join(", ")}` };
}

/**
 * Whether the viewer may open files attached to a checklist line: the firm always; facility staff once the application has
 * reached the stage's tier and the line is not limited to other roles. A request line is decided by its request.
 */
export function canOpenLineFiles(
  db: Db, viewer: ActorRef | null | undefined, app: Application,
  line: Pick<MergedLine, "mergedKey" | "source" | "stage" | "visibleToRoles">
): OpenDecision {
  if (isFirmMember(db, viewer, app.firmId)) return { ok: true };
  const fr = facilityRolesOf(db, viewer, app.facilityId);
  const tier = applicationTier(db, app);
  if (!fr || tier < 1) return { ok: false, reason: NO_ACCESS };
  if (line.source === "request") {
    const req = db.docRequests.find((r) => `request:${r.id}` === line.mergedKey && r.applicationId === app.id);
    return req ? canOpenRequestFiles(db, viewer, req) : { ok: false, reason: NO_ACCESS };
  }
  const need = STAGE_MIN_TIER[line.stage];
  if (tier < need) return { ok: false, reason: TIER_REASON[need as 2 | 3] };
  return roleGate(fr.roles, fr.facility, line.visibleToRoles);
}

/** Files in a document request's thread: the firm; facility staff holding one of the request's roles (none listed = all) or the owner. */
export function canOpenRequestFiles(
  db: Db, viewer: ActorRef | null | undefined,
  req: Pick<DocumentRequest, "applicationId" | "firmId" | "facilityId" | "visibleToRoles">
): OpenDecision {
  if (isFirmMember(db, viewer, req.firmId)) return { ok: true };
  const fr = facilityRolesOf(db, viewer, req.facilityId);
  const app = db.applications.find((x) => x.id === req.applicationId);
  if (!fr || !app || applicationTier(db, app) < 1) return { ok: false, reason: NO_ACCESS };
  return roleGate(fr.roles, fr.facility, req.visibleToRoles);
}

/** Trial record files: members of the record's firm and of its facility. */
export function canOpenRecordFiles(db: Db, viewer: ActorRef | null | undefined, rec: Pick<TrialRecord, "firmId" | "facilityId">): boolean {
  return isFirmMember(db, viewer, rec.firmId) || !!facilityRolesOf(db, viewer, rec.facilityId);
}
