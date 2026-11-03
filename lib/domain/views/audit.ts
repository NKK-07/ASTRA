// The audit log as the signed-in person may see it (docs/plan.md 4.4 and M1-15). Pure. No cap on the number of entries.
import { auditText } from "../audit";
import { activeRoles, can } from "../permissions";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { AuditEntry, Db, FacilityOrg, ISODateTime } from "../types";

export const AUDIT_PAGE_SIZE = 100;

/**
 * Platform admins and MoD oversight see every entry. Firm members see entries scoped to their firm, facility members
 * entries scoped to their facility. Anyone else (or nobody) sees nothing. Oldest first, as stored.
 */
export function visibleAudit(db: Db, viewer: ActorRef | null | undefined): AuditEntry[] {
  if (!viewer || !viewer.orgId) return [];
  const org = db.orgs.find((o) => o.id === viewer.orgId);
  if (!org || !db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === org.id)) return [];
  if (can(db, viewer, "audit.view_all")) return db.audit;
  const account = db.accounts.find((a) => a.id === viewer.accountId);
  if (!account || account.disabled || account.mustChangePasscode) return [];
  if (activeRoles(db, viewer.accountId, org.id).length === 0) return []; // a member whose roles were all revoked sees nothing
  if (org.kind === "firm") return db.audit.filter((e) => e.scope.firmId === org.id);
  if (org.kind === "facility") {
    const submitted = submittedSeqs(db);
    return db.audit.filter((e) => e.scope.facilityId === org.id && !beforeSubmission(db, e, submitted));
  }
  return [];
}

// Plan 4.4: a facility sees nothing about an application until it is submitted. Commands already write draft-time entries
// with a firm scope only; this is the second lock, so a wrong scope can never show a draft to the facility.
/** For each application that has been submitted, the sequence number of its "submitted" entry. */
function submittedSeqs(db: Db): Map<string, number> {
  const seqs = new Map<string, number>();
  for (const e of db.audit) if (e.action === "application.submitted" && e.target.kind === "application" && !seqs.has(e.target.id)) seqs.set(e.target.id, e.seq);
  return seqs;
}

/** True for an entry about an application that is still a draft (or was deleted as one) or that was written before it was submitted. */
function beforeSubmission(db: Db, e: AuditEntry, submitted: Map<string, number>): boolean {
  const appId = e.scope.applicationId ?? (e.target.kind === "application" ? e.target.id : undefined);
  if (!appId) return false;
  const app = db.applications.find((a) => a.id === appId);
  if (!app || app.status === "draft") return true;
  const at = submitted.get(appId);
  return at !== undefined && e.seq < at;
}

export interface AuditRow {
  seq: number;
  at: ISODateTime;
  who: { name: string; org: string; roles: string } | null;
  action: string;
  target: string;
}

const TARGET_KIND_LABEL: Record<AuditEntry["target"]["kind"], string> = {
  account: "Account", org: "Organisation", membership: "Membership", checklist: "Checklist", test: "Test", document: "Document",
  product: "Product", application: "Application", request: "Request", rule: "Priority rule", window: "Reserved window",
  slot: "Slot request", record: "Trial record", backup: "Backup"
};
/** Only these ids are shown to people (plan 6.6). */
const SHOWN_ID = /^(APP|REQ|WIN|REC)-/;

function targetLabel(db: Db, e: AuditEntry): string {
  const { kind, id } = e.target;
  if (kind === "account") return db.accounts.find((a) => a.id === id)?.name ?? "Account";
  if (kind === "org") return db.orgs.find((o) => o.id === id)?.name ?? "Organisation";
  if (SHOWN_ID.test(id)) return id;
  return TARGET_KIND_LABEL[kind];
}

export function auditRow(db: Db, e: AuditEntry): AuditRow {
  let who: AuditRow["who"] = null;
  if (e.actor) {
    const org = db.orgs.find((o) => o.id === e.actor!.orgId);
    const custom = (org as FacilityOrg | undefined)?.customRoles ?? [];
    who = { name: e.actor.name, org: e.actor.orgName, roles: e.actor.roles.map((r) => roleLabel(r, custom)).join(", ") };
  }
  return { seq: e.seq, at: e.at, who, action: auditText(e.action, e.params), target: targetLabel(db, e) };
}

export interface AuditPage { rows: AuditRow[]; page: number; pages: number; total: number }

/** Newest first, 100 per page. `page` is 1-based and is clamped into range. */
export function auditPage(db: Db, viewer: ActorRef | null | undefined, page: number): AuditPage {
  const all = visibleAudit(db, viewer);
  const pages = Math.max(1, Math.ceil(all.length / AUDIT_PAGE_SIZE));
  const p = Math.min(pages, Math.max(1, Number.isFinite(page) ? Math.floor(page) : 1));
  const end = all.length - (p - 1) * AUDIT_PAGE_SIZE;
  const start = Math.max(0, end - AUDIT_PAGE_SIZE);
  const rows: AuditRow[] = [];
  for (let i = end - 1; i >= start; i--) rows.push(auditRow(db, all[i]));
  return { rows, page: p, pages, total: all.length };
}
