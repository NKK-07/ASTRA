// The firm's access log: who outside the firm opened or downloaded one of its files (docs/plan.md 4.3, T-028, DES-29). Pure.
// Visible only to members of the firm that owns the files. Newest first, grouped by India calendar date.
import { istDate } from "../../core/dates";
import { can } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { AccessEvent, Db, FacilityOrg, Id, ISODate, ISODateTime } from "../types";

export interface AccessLogRow {
  id: Id; at: ISODateTime;
  /** "10:15 IST", the time of day; the date is the group heading. */
  time: string;
  who: string; roles: string; org: string;
  file: string; context: string;
  action: "Opened" | "Downloaded";
  applicationId: Id | null;
}
export interface AccessLogDay { date: ISODate; rows: AccessLogRow[] }
export interface AccessLogModel {
  total: number;
  /** Events after the filter, which is also what `days` holds. */
  shown: number;
  days: AccessLogDay[];
  /** Applications of this firm that have at least one event, for the filter. */
  applications: { id: Id; label: string }[];
  /** The applied filter, or null when it names an application with no events (it is then ignored). */
  applicationId: Id | null;
}

export const ACCESS_LOG_INTRO = "Recorded each time someone outside your firm opens or downloads one of your files.";
export const ACCESS_LOG_EMPTY = "No one outside your firm has opened your files yet.";

/** The application an event belongs to, found from the stored thing it was opened from. */
function applicationOf(db: Db, e: AccessEvent): Id | null {
  const { kind, id } = e.context;
  if (kind === "application_line") return db.applications.some((a) => a.id === id) ? id : null;
  if (kind === "document_request") return db.docRequests.find((r) => r.id === id)?.applicationId ?? null;
  if (kind === "trial_record") return db.records.find((r) => r.id === id)?.applicationId ?? null;
  if (kind === "slot_milestone") return db.slotRequests.find((s) => s.id === id)?.applicationId ?? null;
  return null;
}

const timeOfDay = (iso: ISODateTime): string => {
  const ist = new Date(Date.parse(iso) + (5 * 60 + 30) * 60_000).toISOString();
  return `${ist.slice(11, 16)} IST`;
};

/**
 * The events for the firm the viewer acts for, or null when the viewer is not a member of a firm that may see its log.
 * `applicationId` narrows the list to one application; an id with no events is ignored rather than showing an empty page.
 */
export function accessLogView(db: Db, viewer: ActorRef | null | undefined, applicationId?: string | null): AccessLogModel | null {
  if (!viewer?.orgId || !can(db, viewer, "firm.view_access_log")) return null;
  const firm = db.orgs.find((o) => o.kind === "firm" && o.id === viewer.orgId);
  if (!firm) return null;
  const events = db.accessLog.filter((e) => e.firmId === firm.id);
  const appOf = new Map(events.map((e) => [e.id, applicationOf(db, e)] as const));

  const withEvents = [...new Set([...appOf.values()].filter((x): x is Id => !!x))].sort();
  const applications = withEvents.map((id) => {
    const app = db.applications.find((a) => a.id === id);
    const facility = app ? db.orgs.find((o) => o.id === app.facilityId)?.name : undefined;
    return { id, label: facility ? `${id} · ${facility}` : id };
  });
  const filter = applicationId && withEvents.includes(applicationId) ? applicationId : null;

  const chosen = events.filter((e) => !filter || appOf.get(e.id) === filter);
  const days: AccessLogDay[] = [];
  // Newest first: later events are appended later, so walk back (ties on the same instant keep the later id first).
  const ordered = [...chosen].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  for (const e of ordered) {
    const date = istDate(e.at);
    const custom = (db.orgs.find((o) => o.id === e.viewer.orgId) as FacilityOrg | undefined)?.customRoles ?? [];
    const row: AccessLogRow = {
      id: e.id, at: e.at, time: timeOfDay(e.at),
      who: e.viewer.name,
      roles: e.viewerKind === "mod_oversight" ? "MoD oversight" : e.viewer.roles.map((r) => roleLabel(r, custom)).join(", "),
      org: e.viewer.orgName, file: e.file.name, context: e.context.label,
      action: e.action === "download" ? "Downloaded" : "Opened",
      applicationId: appOf.get(e.id) ?? null
    };
    const last = days[days.length - 1];
    if (last && last.date === date) last.rows.push(row);
    else days.push({ date, rows: [row] });
  }
  return { total: events.length, shown: chosen.length, days, applications, applicationId: filter };
}
