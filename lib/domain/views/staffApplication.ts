// The facility's side of one application (docs/plan.md 4.2, 6.5; M3-09 and M3-10). Pure.
// Built from what was fixed at submit (bound checklist, snapshots) and the firm's responses, gated line by line through
// lib/domain/access.ts, so a restricted line never hands its file names to the screen. A facility never sees a draft or
// another facility's application: `staffApplicationView` returns null for both.
import { lineSatisfied, STAGE_ORDER, type LineType, type MergedLine, type Requirement, type Stage } from "../../core/checklist";
import { daysBetween, istDate } from "../../core/dates";
import { FIRM_TYPES, SCHEMES } from "../../core/reference";
import { acting, canOpenLineFiles, canSeeApplication } from "../access";
import { activeRoles, can } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Application, Db, DocumentRequest, FacilityOrg, FacilityRole, FileRef, Id, ISODate, ISODateTime, RejectionCategory, RequestStatus } from "../types";
import { auditRow, visibleAudit, type AuditRow } from "./audit";
import { assignableRoles } from "./facility";

export type StaffLineStatus = "satisfied" | "waiver_pending" | "waived" | "missing";

export interface StaffLine {
  mergedKey: string;
  name: string;
  /** Why the facility asks for it (its own words). */
  reason: string;
  type: LineType;
  declarationText?: string;
  requirement: Requirement;
  /** "Platform default v1", "Proof Range A v2". */
  sourceTag: string;
  /** The line depends on an answer the firm has not given. */
  undecided: boolean;
  status: StaffLineStatus;
  /** Null when the viewer may open this line's content. Otherwise why not, e.g. "Restricted to: Safety officer". */
  lockedReason: string | null;
  /** Only filled when the viewer may open it. */
  files: FileRef[];
  text?: string;
  declaration?: { byName: string; at: ISODateTime };
  skipRequest?: {
    reason: string; requestedAt: ISODateTime;
    decision?: { accepted: boolean; note: string; byName: string; at: ISODateTime };
  };
  /** A refused skip request re-opened this line for the firm. */
  reopened: boolean;
  /** The viewer may accept or refuse the pending skip request on this line. */
  canDecideSkip: boolean;
}

export interface StaffStage {
  stage: Stage;
  /** "When they apply" etc. (plan 6.6) */
  label: string;
  opened: boolean;
  /** Said when the stage is not open yet: "Opens when Proof Range A approves the application." */
  opensNote: string | null;
  canOpenEarly: boolean;
  lines: StaffLine[];
}

export interface StaffRequestRow {
  id: Id; what: string; status: RequestStatus; required: boolean;
  dueDate: ISODate; overdue: boolean;
}

export interface StaffDecision {
  /** Set once approved or rejected. */
  decided: { kind: "approved" | "rejected"; categoryLabel: string | null; note: string; overrideReason: string | null; byName: string; at: ISODateTime } | null;
  /** The panel can act: undecided, and the viewer is allowed to decide. */
  canAct: boolean;
  /** Why the buttons are disabled; null when they work (or when the application is already decided). */
  disabledReason: string | null;
  /** Required requests still open (waiting for the firm). */
  openRequiredCount: number;
  /** Stages the viewer can open early. */
  openableStages: Stage[];
}

export interface StaffApplicationView {
  id: Id;
  firmName: string; facilityName: string; productName: string;
  status: Application["status"];
  awaitingFirm: boolean;
  submittedAt: ISODateTime | null;
  checklistLabel: string;
  tests: string[];
  schemeLabel: string;
  attention: { repliesToCheck: number; skipRequestsToDecide: number };
  snapshot: {
    firm: NonNullable<Application["firmSnapshot"]>;
    product: NonNullable<Application["productSnapshot"]>;
    scheme: NonNullable<Application["schemeSnapshot"]> | null;
    schemeName: string;
    tests: NonNullable<Application["testSnapshot"]>;
    firmTypeLabel: string;
    addressText: string;
  };
  /** Who is looking, for the "What the firm will see" preview. */
  viewer: { name: string; roleLabels: string[] };
  stages: StaffStage[];
  /** Lines that do not apply to this application (name and why it is listed, for the record). */
  notApplicable: { mergedKey: string; name: string }[];
  requests: { open: StaffRequestRow[]; closed: StaffRequestRow[] };
  canRaiseRequest: boolean;
  /** Roles a request's reply can be limited to. The facility owner always sees replies. */
  requestRoles: { role: FacilityRole; label: string }[];
  decision: StaffDecision;
  timeline: AuditRow[];
}

export const REJECTION_LABELS: Record<RejectionCategory, string> = {
  outside_capability: "Outside our capability", incomplete: "Incomplete", safety: "Safety reasons", eligibility: "Not eligible", other: "Other"
};
export const REJECTION_ORDER: RejectionCategory[] = ["outside_capability", "incomplete", "safety", "eligibility", "other"];

const STAGE_LABELS_STAFF: Record<Stage, string> = {
  apply: "When they apply", after_approval: "After you approve", before_trial: "Before the trial", after_trial: "After the trial"
};

const isFirmMember = (db: Db, viewer: ActorRef, firmId: Id): boolean =>
  db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === firmId);

const isDecidable = (app: Pick<Application, "status">): boolean => app.status === "submitted" || app.status === "under_review";

/** Versions fixed at submit, e.g. "Platform defaults v1 and Proof Range A v1". */
function checklistLabel(app: Application, facilityName: string): string {
  const v = app.bound?.versions;
  if (!v) return "not fixed yet";
  const parts: string[] = [];
  if (v.platform > 0) parts.push(`Platform defaults v${v.platform}`);
  if (v.owner > 0) parts.push("Owner defaults v" + v.owner);
  if (v.facility > 0) parts.push(`${facilityName} v${v.facility}`);
  return parts.length === 0 ? "no published checklist" : parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function toRow(req: DocumentRequest, today: ISODate): StaffRequestRow {
  const live = req.status === "open";
  return { id: req.id, what: req.what, status: req.status, required: req.required, dueDate: req.dueDate, overdue: live && daysBetween(today, req.dueDate) < 0 };
}

/**
 * Everything the facility's workspace shows for one application, or null when the viewer may not see it (not acting for
 * this facility, a draft, or another facility's application).
 */
export function staffApplicationView(db: Db, viewer: ActorRef | null | undefined, applicationId: Id, now: ISODateTime): StaffApplicationView | null {
  const a = acting(db, viewer);
  const app = db.applications.find((x) => x.id === applicationId);
  if (!a || !viewer || !app || a.org.kind !== "facility" || a.org.id !== app.facilityId) return null;
  if (!canSeeApplication(db, viewer, app) || !app.bound || !app.firmSnapshot || !app.productSnapshot) return null;
  const facility = a.org as FacilityOrg;
  const today = istDate(now);
  const firmName = app.firmSnapshot.name;

  const requests = db.docRequests.filter((r) => r.applicationId === app.id);
  const openRequired = requests.filter((r) => r.required && r.status === "open").length;
  const mayDecide = can(db, viewer, "facility.decide");
  const decidable = isDecidable(app) || app.status === "approved";
  const member = isFirmMember(db, viewer, app.firmId);

  // ---- checklist by stage ----
  const lines = app.bound.lines.filter((l) => l.source !== "request");
  const toLine = (l: MergedLine): StaffLine => {
    const r = app.responses[l.mergedKey];
    const open = canOpenLineFiles(db, viewer, app, l);
    const skip = r?.waiver;
    const status = lineSatisfied(l, r);
    return {
      mergedKey: l.mergedKey, name: l.name, reason: l.reason, type: l.type, ...(l.declarationText ? { declarationText: l.declarationText } : {}),
      requirement: l.effectiveRequirement, sourceTag: `${l.sourceLabel} v${l.sourceVersion}`, undecided: l.applies === "unknown",
      status, lockedReason: open.ok ? null : open.reason,
      files: open.ok ? (r?.files ?? []).map((f) => f.file) : [],
      ...(open.ok && r?.text ? { text: r.text } : {}),
      ...(open.ok && r?.declaration ? { declaration: { byName: r.declaration.by.name, at: r.declaration.at } } : {}),
      ...(skip ? {
        skipRequest: {
          reason: skip.reason, requestedAt: skip.requestedAt,
          ...(skip.decision ? { decision: { accepted: skip.decision.accepted, note: skip.decision.note, byName: skip.decision.by.name, at: skip.decision.at } } : {})
        }
      } : {}),
      reopened: !!r?.reopenedAt,
      canDecideSkip: !!skip && !skip.decision && mayDecide && !member && decidable
    };
  };
  const shown = lines.filter((l) => l.applies !== false);
  const openable = (s: Stage): boolean => s !== "apply" && !app.openedStages.includes(s) && mayDecide && !member && decidable;
  const stages: StaffStage[] = STAGE_ORDER.map((stage) => {
    const opened = app.openedStages.includes(stage);
    return {
      stage, label: STAGE_LABELS_STAFF[stage], opened,
      opensNote: opened ? null : stage === "after_trial" ? "Opens after the first trial record is created." : `Opens when ${facility.name} approves the application.`,
      canOpenEarly: openable(stage),
      lines: shown.filter((l) => l.stage === stage).map(toLine)
    };
  });
  const skipsToDecide = stages.reduce((n, s) => n + s.lines.filter((l) => !!l.skipRequest && !l.skipRequest.decision).length, 0);

  // ---- decision ----
  let disabledReason: string | null = null;
  if (!mayDecide) disabledReason = "Only the facility owner and operators can decide an application.";
  else if (member) disabledReason = `You are also a member of ${firmName}, so another person must decide.`;
  const d = app.decision;
  const decision: StaffDecision = {
    decided: d ? {
      kind: d.kind, categoryLabel: d.category ? REJECTION_LABELS[d.category] : null, note: d.note, overrideReason: d.overrideReason ?? null,
      byName: d.by.name, at: d.at
    } : null,
    canAct: isDecidable(app) && !disabledReason,
    disabledReason: isDecidable(app) ? disabledReason : null,
    openRequiredCount: openRequired,
    openableStages: STAGE_ORDER.filter(openable)
  };

  // ---- requests, roles, timeline ----
  const rows = requests.map((r) => toRow(r, today));
  const live = (r: StaffRequestRow) => r.status === "open" || r.status === "supplied";
  const reqIds = new Set(requests.map((r) => r.id));
  const timeline = visibleAudit(db, viewer)
    .filter((e) => e.scope.applicationId === app.id || (e.target.kind === "application" && e.target.id === app.id) || (e.target.kind === "request" && reqIds.has(e.target.id)))
    .map((e) => auditRow(db, e))
    .reverse();

  const scheme = app.schemeSnapshot ?? null;
  return {
    id: app.id, firmName, facilityName: facility.name, productName: app.productSnapshot.name, status: app.status,
    awaitingFirm: (app.status === "submitted" || app.status === "under_review") && requests.some((r) => r.status === "open"),
    submittedAt: app.submittedAt ?? null,
    checklistLabel: checklistLabel(app, facility.name),
    tests: (app.testSnapshot ?? []).map((t) => t.name),
    schemeLabel: scheme ? SCHEMES[scheme.scheme]?.name ?? scheme.scheme : SCHEMES.own.name,
    attention: { repliesToCheck: requests.filter((r) => r.status === "supplied").length, skipRequestsToDecide: skipsToDecide },
    snapshot: {
      firm: app.firmSnapshot, product: app.productSnapshot, scheme,
      schemeName: scheme ? SCHEMES[scheme.scheme]?.name ?? scheme.scheme : SCHEMES.own.name,
      tests: app.testSnapshot ?? [],
      firmTypeLabel: app.firmSnapshot.firmType === "other" ? "Other" : FIRM_TYPES.find((t) => t.id === app.firmSnapshot!.firmType)?.label ?? app.firmSnapshot.firmType,
      addressText: [app.firmSnapshot.address.line1, app.firmSnapshot.address.line2, app.firmSnapshot.address.city, app.firmSnapshot.address.state, app.firmSnapshot.address.pin]
        .filter((p) => !!p).join(", ")
    },
    viewer: { name: a.account.name, roleLabels: activeRoles(db, a.account.id, a.org.id).map((r) => roleLabel(r, facility.customRoles)) },
    stages,
    notApplicable: lines.filter((l) => l.applies === false).map((l) => ({ mergedKey: l.mergedKey, name: l.name })),
    requests: {
      open: rows.filter(live).sort((x, y) => (x.status === y.status ? 0 : x.status === "supplied" ? -1 : 1)),
      closed: rows.filter((r) => !live(r))
    },
    canRaiseRequest: can(db, viewer, "facility.raise_request") && (app.status === "submitted" || app.status === "under_review" || app.status === "approved"),
    requestRoles: assignableRoles(facility).filter((r) => r.role !== "facility_owner").map((r) => ({ role: r.role, label: r.label })),
    decision, timeline
  };
}
