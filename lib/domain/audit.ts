// The audit trail. Append-only: nothing here edits or removes an entry, and there is no cap. See docs/plan.md 3.9.
import { fill, type Params } from "../core/text";
import { AppError, DomainError } from "./errors";
import { nextSeq } from "./ids";
import { actorStamp, type ActorRef } from "./stamp";
import type { AuditEntry, Db, ISODateTime } from "./types";

/** English templates, one per action code. Placeholders name keys of the entry's params. */
export const AUDIT_TEXT = {
  "platform.bootstrapped": "Set up the platform {org}",
  "account.created": "Created account {account}",
  "auth.signed_in": "Signed in",
  "auth.signed_out": "Signed out",
  "auth.passcode_changed": "Changed passcode",
  "auth.passcode_reset": "Reset the passcode of {account}",
  "member.added": "Added {account} to {org}",
  "role.granted": "Granted role {role} to {account}",
  "role.revoked": "Removed role {role} from {account}",
  "role.confirmed": "Confirmed role {role} for {account}",
  "role.refused": "Refused role {role} for {account}",
  "org.registered": "Registered {org}",
  "org.verified": "Verified {org}",
  "org.rejected": "Rejected the registration of {org}",
  "org.resubmitted": "Resubmitted {org} for verification",
  "facility.profile_updated": "Updated the facility profile of {org}",
  "facility.batching_updated": "Updated the batching lists of {org}",
  "facility.custom_role_added": "Added the role {role}",
  "test.saved": "Saved test {test}",
  "test.deactivated": "Removed test {test}",
  "checklist.published": "Published checklist version {version}",
  "firm.profile_updated": "Updated the firm profile",
  "document.added": "Added document {document}",
  "document.archived": "Archived document {document}",
  "scheme_link.saved": "Saved scheme link {scheme}",
  "product.saved": "Saved product {product}",
  "application.drafted": "Started application {app}",
  "application.deleted": "Deleted draft application {app}",
  "application.submitted": "Submitted application {app}",
  "application.waiver_requested": "Asked to skip a line on application {app}",
  "application.waiver_decided": "Decided a skip request on application {app}",
  "application.review_started": "Started review of application {app}",
  "application.stage_opened": "Opened stage {stage} on application {app}",
  "application.approved": "Approved application {app}",
  "application.rejected": "Rejected application {app}",
  "application.completed": "Completed application {app}",
  "request.raised": "Raised request {request}",
  "request.responded": "Responded to request {request}",
  "request.reopened": "Reopened request {request}",
  "request.waived": "Skipped request {request}",
  "request.withdrawn": "Withdrew request {request}",
  "rule.versioned": "Saved priority rule version {version}",
  "window.created": "Created window {window}",
  "window.opened": "Opened window {window}",
  "window.closed": "Closed window {window}",
  "slot.requested": "Requested a slot in window {window}",
  "slot.milestone_reviewed": "Reviewed a milestone claim in window {window}",
  "allocation.proposed": "Proposed allocation {proposal} for window {window}",
  "allocation.bumped": "Bumped a request in window {window}",
  "allocation.reinstated": "Reinstated a request in window {window}",
  "window.published": "Published window {window}",
  "record.created": "Created record {record}",
  "record.files_added": "Added files to record {record}",
  "record.result_entered": "Entered the result of record {record}",
  "record.signed": "Signed record {record}",
  "record.sealed": "Sealed record {record}",
  "record.verified": "Verified record {record}",
  "record.passport_published": "Published the Trial Passport of record {record}",
  "record.passport_withdrawn": "Withdrew the Trial Passport of record {record}",
  "backup.exported": "Exported a backup",
  "backup.imported": "Imported a backup",
  "backup.imported_history_changed": "Imported a backup that replaced the audit history ({auditBefore} entries before, {auditAfter} after)"
} as const satisfies Record<string, string>;

export type AuditActionCode = keyof typeof AUDIT_TEXT;
export const AUDIT_ACTIONS = Object.keys(AUDIT_TEXT) as AuditActionCode[];

export function auditText(action: string, params: Params): string {
  const tpl = (AUDIT_TEXT as Record<string, string>)[action];
  return tpl ? fill(tpl, params) : action;
}

export interface AuditCtx { now: ISODateTime; actor: ActorRef | null }
export interface AppendAuditOptions {
  /** Bootstrap, registration and sign-in name the account they act for; it is not in the session yet. */
  actorOverride?: ActorRef;
  /** Only for "restored on an empty browser", where no account exists. */
  allowNoActor?: boolean;
}

/** Adds one entry. The only way to write to db.audit. */
export function appendAudit(
  db: Db, ctx: AuditCtx, action: AuditActionCode, target: AuditEntry["target"],
  params: AuditEntry["params"], scope: AuditEntry["scope"], opts: AppendAuditOptions = {}
): AuditEntry {
  const ref = opts.actorOverride ?? ctx.actor;
  if (!ref && !opts.allowNoActor) throw new DomainError("forbidden", "Sign in first.");
  const entry: AuditEntry = {
    seq: nextSeq(db, "AUD"), at: ctx.now, actor: ref ? actorStamp(db, ref) : null,
    action, target, params, scope
  };
  db.audit.push(entry);
  return entry;
}

/**
 * Bug guard used by the dispatcher: the audit list may only grow. Every earlier entry must be the same object
 * (immer's structural sharing keeps untouched entries identical, so an edit or a removal is caught exactly).
 */
export function assertAuditAppendOnly(before: Db, after: Db): void {
  if (after.audit.length < before.audit.length) throw new AppError("unexpected", "An audit entry was removed.");
  for (let i = 0; i < before.audit.length; i++) {
    if (after.audit[i] !== before.audit[i]) throw new AppError("unexpected", `Audit entry ${before.audit[i].seq} was changed.`);
  }
}
