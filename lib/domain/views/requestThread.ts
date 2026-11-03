// What the request thread and the activity panel show (docs/plan.md 3.5, 4.2, M3-08, M3-10). Pure.
// A request thread is one document request with its messages; the firm replies, facility staff reopen, skip or withdraw.
// Who may do what is decided here (the commands decide again), so components never look at roles themselves.
import { daysBetween } from "../../core/dates";
import { acting, canOpenRequestFiles, canSeeApplication } from "../access";
import { can } from "../permissions";
import { roleLabel } from "../roles";
import { activeRoles, type ActorRef } from "../stamp";
import type { Db, DocumentRequest, FacilityOrg, FileRef, Id, ISODate, ISODateTime, RequestMessage, RequestStatus, RoleKey } from "../types";
import { auditRow, visibleAudit, type AuditRow } from "./audit";

const FACILITY_OWNER: RoleKey = "facility_owner";

export interface ThreadActor { name: string; org: string; roles: string }

export interface ThreadMessage {
  id: string;
  kind: RequestMessage["kind"];
  /** "Asked", "Replied", "Sent back", "Skipped", "Withdrawn", "Comment". */
  label: string;
  by: ThreadActor;
  at: ISODateTime;
  text: string;
  files: Pick<FileRef, "sha256" | "name" | "size" | "mime">[];
  /** The reopen reason stands out so the firm sees why it was sent back. */
  highlight: boolean;
  /** Set when the viewer is facility staff without the request's role: the reply is not shown. */
  restricted: boolean;
}

export interface RequestThreadView {
  id: Id;
  applicationId: Id;
  status: RequestStatus;
  what: string;
  why: string;
  responseType: DocumentRequest["responseType"];
  required: boolean;
  raisedBy: ThreadActor;
  raisedAt: ISODateTime;
  dueDate: ISODate;
  /** Whole days from today to the due date; negative when past. */
  dueInDays: number;
  /** Open and past its due date. */
  overdue: boolean;
  /** Role names that can open the reply; empty means every facility role. */
  visibleTo: string[];
  /** "Only Safety officer and the facility owner can see your reply." */
  visibilitySentence: string;
  /** Set when the viewer is facility staff who cannot open the reply: "Restricted to: Safety officer". */
  restrictedReason: string | null;
  messages: ThreadMessage[];
  can: { reply: boolean; reopen: boolean; waive: boolean; withdraw: boolean };
}

const KIND_LABEL: Record<RequestMessage["kind"], string> = {
  raise: "Asked", response: "Replied", reopen: "Sent back", waive: "Skipped", withdraw: "Withdrawn", comment: "Comment"
};

function facilityOf(db: Db, id: Id): FacilityOrg | undefined {
  return db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id);
}

function actorView(db: Db, stamp: DocumentRequest["raisedBy"]): ThreadActor {
  const org = db.orgs.find((o) => o.id === stamp.orgId);
  const custom = (org as FacilityOrg | undefined)?.customRoles ?? [];
  return { name: stamp.name, org: stamp.orgName, roles: stamp.roles.map((r) => roleLabel(r, custom)).join(", ") };
}

/** "Only Safety officer and the facility owner can see your reply." (the firm reads "your reply", facility staff "the reply") */
export function visibilitySentence(roleNames: string[], facilityName: string, reply = "your reply"): string {
  if (roleNames.length === 0) return `Everyone at ${facilityName} can see ${reply}.`;
  const list = roleNames.length === 1 ? roleNames[0] : `${roleNames.slice(0, -1).join(", ")} and ${roleNames[roleNames.length - 1]}`;
  return `Only ${list} and the facility owner can see ${reply}.`;
}

/**
 * One request as the viewer sees it, or null when the request does not belong to the application or the viewer may not
 * see the application. `today` is an India calendar date.
 */
export function requestThreadView(db: Db, viewer: ActorRef | null | undefined, applicationId: Id, requestId: Id, today: ISODate): RequestThreadView | null {
  const app = db.applications.find((a) => a.id === applicationId);
  const req = db.docRequests.find((r) => r.id === requestId && r.applicationId === applicationId);
  if (!app || !req || !canSeeApplication(db, viewer, app)) return null;
  const a = acting(db, viewer);
  if (!a) return null;

  const facility = facilityOf(db, req.facilityId);
  const visibleTo = req.visibleToRoles.map((r) => roleLabel(r, facility?.customRoles ?? []));
  const isFirm = a.org.kind === "firm" && a.org.id === req.firmId;
  const isFacility = a.org.kind === "facility" && a.org.id === req.facilityId;
  const files = canOpenRequestFiles(db, viewer, req);
  const restricted = isFacility && !files.ok;

  const roles = isFacility ? activeRoles(db, a.account.id, a.org.id) : [];
  const raiser = isFacility && req.raisedBy.accountId === a.account.id;
  const mayManage = isFacility && can(db, viewer, "facility.raise_request") && (raiser || roles.includes("operator") || roles.includes(FACILITY_OWNER));

  // The first message repeats the reason, which the header shows as a quote.
  const shown = req.thread.filter((m) => !(m.kind === "raise" && m.text.trim() === req.why.trim()));
  const messages: ThreadMessage[] = shown.map((m) => {
    const hide = restricted && m.kind === "response";
    return {
      id: m.id, kind: m.kind, label: KIND_LABEL[m.kind], by: actorView(db, m.by), at: m.at,
      text: hide ? "" : m.text,
      files: hide ? [] : m.files.map((f) => ({ sha256: f.file.sha256, name: f.file.name, size: f.file.size, mime: f.file.mime })),
      highlight: m.kind === "reopen", restricted: hide
    };
  });

  const dueInDays = daysBetween(today, req.dueDate);
  return {
    id: req.id, applicationId: req.applicationId, status: req.status, what: req.what, why: req.why,
    responseType: req.responseType, required: req.required,
    raisedBy: actorView(db, req.raisedBy), raisedAt: req.createdAt,
    dueDate: req.dueDate, dueInDays, overdue: req.status === "open" && dueInDays < 0,
    visibleTo, visibilitySentence: visibilitySentence(visibleTo, facility?.name ?? "the facility", isFacility ? "the reply" : "your reply"),
    restrictedReason: restricted && !files.ok ? files.reason : null,
    messages,
    can: {
      reply: isFirm && req.status === "open" && can(db, viewer, "firm.respond"),
      reopen: mayManage && req.status === "supplied",
      waive: mayManage && (req.status === "open" || req.status === "supplied"),
      withdraw: raiser && can(db, viewer, "facility.raise_request") && req.status === "open"
    }
  };
}

export interface ApplicationRequestIds {
  /** Still in play: those waiting for the firm (oldest due date first), then those the firm has answered. */
  open: Id[];
  /** How many of `open` wait for a reply from the firm. */
  waiting: number;
  /** Skipped or withdrawn, newest first. */
  closed: Id[];
}

/** The requests of an application split for the page (an answered request stays in the first group until it is skipped); null when the viewer may not see the application. */
export function applicationRequests(db: Db, viewer: ActorRef | null | undefined, applicationId: Id): ApplicationRequestIds | null {
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app || !canSeeApplication(db, viewer, app)) return null;
  const all = db.docRequests.filter((r) => r.applicationId === applicationId);
  const byDue = (x: DocumentRequest, y: DocumentRequest) => x.dueDate.localeCompare(y.dueDate) || x.id.localeCompare(y.id);
  const waiting = all.filter((r) => r.status === "open").sort(byDue);
  const answered = all.filter((r) => r.status === "supplied").sort(byDue);
  const closed = all.filter((r) => r.status === "waived" || r.status === "withdrawn")
    .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt) || y.id.localeCompare(x.id));
  return { open: [...waiting, ...answered].map((r) => r.id), waiting: waiting.length, closed: closed.map((r) => r.id) };
}

/**
 * The audit entries about one application that this viewer may see (the same rules as the audit log), newest first. A
 * facility never sees entries written while the application was a draft, because those carry only the firm's scope.
 */
export function applicationActivity(db: Db, viewer: ActorRef | null | undefined, applicationId: Id): AuditRow[] {
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app || !canSeeApplication(db, viewer, app)) return [];
  const requestIds = new Set(db.docRequests.filter((r) => r.applicationId === applicationId).map((r) => r.id));
  const rows: AuditRow[] = [];
  for (const e of visibleAudit(db, viewer)) {
    const about =
      e.scope.applicationId === applicationId ||
      (e.target.kind === "application" && e.target.id === applicationId) ||
      (e.target.kind === "request" && requestIds.has(e.target.id));
    if (about) rows.push(auditRow(db, e));
  }
  return rows.reverse();
}
