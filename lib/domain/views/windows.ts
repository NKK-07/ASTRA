// What the reserved-window pages show (docs/plan.md 4.4, 6.1, 6.5; M4-02). Pure.
// Later tasks add to this file: allocInputs (M4-03) and queueView (M4-06).
import { daysBetween } from "../../core/dates";
import { fyQuarterOf } from "../../core/quarter";
import { activeRoles, can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, Id, ISODate, PriorityRule, ReservedWindow, WindowStatus } from "../types";
import { ruleInForce, ruleVersion } from "./rule";

export const WINDOW_STEPS: { status: WindowStatus; label: string }[] = [
  { status: "draft", label: "Draft" },
  { status: "open", label: "Open for requests" },
  { status: "closed", label: "Closed" },
  { status: "proposed", label: "Allocation proposed" },
  { status: "published", label: "Published" }
];

/** Who is looking: facility staff, a firm, or platform/MoD oversight. */
export type WindowViewer = "staff" | "firm" | "oversight";

/**
 * Who can see this window. Facility staff: their own facility's windows, all statuses. Firms: windows that are not
 * drafts, of facilities where the firm has an approved (or completed) application. Platform admin and MoD
 * oversight: every window.
 */
export function windowViewerKind(db: Db, actor: ActorRef | null | undefined, win: ReservedWindow): WindowViewer | null {
  if (!actor?.orgId) return null;
  const org = db.orgs.find((o) => o.id === actor.orgId);
  if (!org || !db.memberships.some((m) => m.accountId === actor.accountId && m.orgId === org.id)) return null;
  if (org.kind === "platform") return can(db, actor, "oversight.view") ? "oversight" : null;
  const roles = activeRoles(db, actor.accountId, org.id);
  if (org.kind === "facility") return org.id === win.facilityId && roles.length > 0 ? "staff" : null;
  if (!roles.includes("firm_admin") || win.status === "draft") return null;
  const eligible = db.applications.some((a) => a.firmId === org.id && a.facilityId === win.facilityId && (a.status === "approved" || a.status === "completed"));
  return eligible ? "firm" : null;
}

export interface WindowRow {
  id: Id; facilityId: Id; facilityName: string; quarter: string; days: ISODate[]; dayHours: number; closesOn: ISODate; status: WindowStatus;
}
export interface WindowsList {
  viewer: WindowViewer | "none";
  /** The person acts for a facility and it is not a proof range. */
  notProofRange: boolean;
  /** The person can create windows (a confirmed range authority at a verified proof range). */
  canManage: boolean;
  /** Newest first. */
  rows: WindowRow[];
}

const facilityName = (db: Db, id: Id): string => db.orgs.find((o) => o.id === id)?.name ?? "";

/** The /windows page for the person acting: only the windows they may see. */
export function windowsList(db: Db, actor: ActorRef | null): WindowsList {
  const org = actor?.orgId ? db.orgs.find((o) => o.id === actor.orgId) : undefined;
  const rows: WindowRow[] = [];
  for (const w of db.windows) {
    if (!windowViewerKind(db, actor, w)) continue;
    rows.push({ id: w.id, facilityId: w.facilityId, facilityName: facilityName(db, w.facilityId), quarter: w.quarter, days: w.days, dayHours: w.dayHours, closesOn: w.closesOn, status: w.status });
  }
  rows.sort((a, b) => (b.days[0] ?? "").localeCompare(a.days[0] ?? "") || b.id.localeCompare(a.id));
  const facility = org?.kind === "facility" ? (org as FacilityOrg) : undefined;
  const kind: WindowsList["viewer"] = !org ? "none" : org.kind === "facility" ? "staff" : org.kind === "firm" ? "firm" : can(db, actor, "oversight.view") ? "oversight" : "none";
  return {
    viewer: kind,
    notProofRange: !!facility && facility.facilityKind !== "proof_range",
    canManage: !!facility && facility.facilityKind === "proof_range" && facility.verification.status === "verified" && can(db, actor, "facility.manage_windows"),
    rows
  };
}

export interface StepView { status: WindowStatus; label: string; state: "done" | "current" | "upcoming" }
export interface WindowPage {
  window: ReservedWindow;
  facility: FacilityOrg;
  viewer: WindowViewer;
  /** The viewer is the confirmed range authority of this window's facility. */
  canManage: boolean;
  steps: StepView[];
  /** "Q4 FY2026-27 (Jan–Mar 2027)" */
  quarterLabel: string;
  /** Whole days from `today` to the closing date (negative once it has passed). */
  closesInDays: number;
  /** The rule this window uses: the published run's version once published, else the newest. */
  rule: PriorityRule | undefined;
  ruleVersion: number;
  /** The one action the range authority can take from here (the later steps have their own screens). */
  nextAction: "open" | "close" | null;
}

/** The /windows/[id] page; null when the window does not exist or the viewer may not see it. */
export function windowPage(db: Db, actor: ActorRef | null, windowId: Id, today: ISODate): WindowPage | null {
  const win = db.windows.find((w) => w.id === windowId);
  if (!win) return null;
  const viewer = windowViewerKind(db, actor, win);
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === win.facilityId);
  if (!viewer || !facility) return null;
  const at = WINDOW_STEPS.findIndex((s) => s.status === win.status);
  const published = win.publishedProposalNo !== undefined ? win.proposals.find((p) => p.no === win.publishedProposalNo) : undefined;
  const rule = (published ? ruleVersion(db, facility.id, published.ruleVersion) : undefined) ?? ruleInForce(db, facility.id);
  const canManage = viewer === "staff" && can(db, actor, "facility.manage_windows");
  return {
    window: win, facility, viewer, canManage,
    steps: WINDOW_STEPS.map((s, i) => ({ ...s, state: i < at ? "done" : i === at ? "current" : "upcoming" })),
    quarterLabel: fyQuarterOf(win.days[0]).label,
    closesInDays: daysBetween(today, win.closesOn),
    rule, ruleVersion: rule?.version ?? 0,
    nextAction: canManage ? (win.status === "draft" ? "open" : win.status === "open" ? "close" : null) : null
  };
}
