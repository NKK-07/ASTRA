// Rules for replacing the stored document with a backup (docs/plan.md 2.2; review S2 and S3).
// Pure functions: lib/client/backup.ts runs them inside the same IndexedDB transaction that writes the backup, so the
// authorisation check and the audit entry cannot be skipped or requested on their own.
import { appendAudit, type AuditCtx } from "./audit";
import { DomainError } from "./errors";
import { can } from "./permissions";
import { actorStamp, type ActorRef } from "./stamp";
import type { AuditEntry, Db } from "./types";

export const RESTORE_REFUSED_MESSAGE = "Only a platform admin can restore a backup in a browser that already has accounts. Sign in as one, or use a browser with no data.";

/** True when nothing worth protecting is stored: no accounts and no audit entries (a fresh browser). */
export function isEmptyBrowser(db: Db | null | undefined): boolean {
  return !db || (db.accounts.length === 0 && db.audit.length === 0);
}

/**
 * A restore is allowed on an empty browser (nobody can sign in yet), or when the signed-in actor holds the backup
 * capability in the data being replaced. Anything else (signed out, or a firm or facility user) is refused.
 */
export function assertMayRestore(current: Db | null | undefined, actor: ActorRef | null | undefined): void {
  if (isEmptyBrowser(current)) return;
  if (!current || !can(current, actor, "platform.backup")) throw new DomainError("forbidden", RESTORE_REFUSED_MESSAGE);
}

/** True when `after` keeps every entry of `before` unchanged and in place (it may only have grown). */
export function auditExtends(before: readonly AuditEntry[], after: readonly AuditEntry[]): boolean {
  if (after.length < before.length) return false;
  for (let i = 0; i < before.length; i++) if (JSON.stringify(before[i]) !== JSON.stringify(after[i])) return false;
  return true;
}

export interface ImportAuditInfo {
  files: number;
  /** The document that was replaced; null for a browser that held nothing. */
  previous: Db | null;
  /** Who is restoring (checked against `previous` by assertMayRestore). */
  actor: ActorRef | null;
}

/**
 * Appends the audit entry that records an import to the restored document. The entry always states how many audit
 * entries and which last number existed before and after. When the restored history does not continue the one that
 * was replaced (it is shorter, or differs), the entry is the flagged action `backup.imported_history_changed`.
 */
export function appendImportAudit(restored: Db, ctx: AuditCtx, info: ImportAuditInfo): AuditEntry {
  const prev = info.previous && !isEmptyBrowser(info.previous) ? info.previous : null;
  const params: Record<string, string | number> = {
    files: Math.max(0, Math.floor(info.files) || 0),
    auditBefore: prev ? prev.audit.length : 0,
    lastSeqBefore: prev && prev.audit.length ? prev.audit[prev.audit.length - 1].seq : 0,
    auditAfter: restored.audit.length,
    lastSeqAfter: restored.audit.length ? restored.audit[restored.audit.length - 1].seq : 0
  };
  const changed = prev !== null && !auditExtends(prev.audit, restored.audit);

  // Stamp with the person who restored when they still exist in the restored data; otherwise name them in the entry.
  let stamped: ActorRef | null = null;
  if (info.actor && prev) {
    try {
      params.by = actorStamp(prev, info.actor).name;
      actorStamp(restored, info.actor);
      stamped = info.actor;
    } catch { /* the account is not in the restored data */ }
  }
  if (!stamped) params.note = prev ? "restored by an account that is not in the backup" : "restored on an empty browser";
  return appendAudit(
    restored, { ...ctx, actor: stamped }, changed ? "backup.imported_history_changed" : "backup.imported",
    { kind: "backup", id: "backup" }, params, {}, stamped ? {} : { allowNoActor: true }
  );
}
