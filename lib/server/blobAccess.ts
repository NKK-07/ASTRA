// Who may read the bytes of a stored file. The same rules as opening it in the interface (logFileAccess), checked again
// here against the stored data, so asking the server for a fingerprint it was not told about gets nothing. Server only.
import { acting } from "../domain/access";
import { resolveFileAccess, type FileAccessContext } from "../domain/commands/access";
import { DomainError } from "../domain/errors";
import type { ActorRef } from "../domain/stamp";
import type { ChecklistContent, Db, Id } from "../domain/types";

const NOT_FOUND = "That file does not exist.";

const inContent = (c: ChecklistContent, sha: string) => c.lines.some((l) => l.templateFile?.sha256 === sha);

function isTemplate(db: Db, sha: string): boolean {
  for (const layer of db.checklistLayers) {
    if (inContent(layer.draft, sha) || layer.versions.some((v) => inContent(v, sha))) return true;
  }
  return db.applications.some((a) => a.bound?.lines.some((l) => l.templateFile?.sha256 === sha));
}

/** Does this firm own a file with this fingerprint (its documents, applications, requests, slot evidence, records)? */
function firmOwns(db: Db, firmId: Id, sha: string): boolean {
  if (db.firmDocuments.some((d) => d.firmId === firmId && d.file.sha256 === sha)) return true;
  if (db.applications.some((a) => a.firmId === firmId && Object.values(a.responses).some((r) => r.files.some((f) => f.file.sha256 === sha)))) return true;
  if (db.docRequests.some((r) => r.firmId === firmId && r.thread.some((m) => m.files.some((f) => f.file.sha256 === sha)))) return true;
  if (db.slotRequests.some((s) => s.firmId === firmId && s.milestone.evidence?.file.sha256 === sha)) return true;
  return db.records.some((r) => r.firmId === firmId && r.files.some((f) => f.file.sha256 === sha));
}

/**
 * Throws unless the signed-in person may read this file. With a context (what the interface passes when it opens a file
 * that belongs to someone else's application, request or record) the answer is exactly logFileAccess's. Without one:
 * checklist templates are for every signed-in person; a firm member may read the firm's own files; a facility may read
 * its own authorising letter.
 */
export function assertMayReadBlob(db: Db, actor: ActorRef | null, sha256: string, context: FileAccessContext | null): void {
  const a = acting(db, actor);
  if (!a) throw new DomainError("forbidden", "Sign in first.");
  if (context) {
    resolveFileAccess(db, actor, { context, sha256, action: "open" });
    return;
  }
  if (isTemplate(db, sha256)) return;
  if (a.org.kind === "firm" && firmOwns(db, a.org.id, sha256)) return;
  if (a.org.kind === "facility" && a.org.authorisingLetter.sha256 === sha256) return;
  throw new DomainError("not_found", NOT_FOUND);
}

/** The context in a download's query string, or null. Only the five kinds the access check knows. */
export function contextFromQuery(q: URLSearchParams): FileAccessContext | null {
  const kind = q.get("kind");
  const id = q.get("id");
  if (!kind) return null;
  if (!id || id.length > 80) throw new DomainError("invalid", "That kind of file cannot be opened yet.");
  if (kind === "application_line") {
    const lineKey = q.get("lineKey");
    if (!lineKey || lineKey.length > 200) throw new DomainError("invalid", "That kind of file cannot be opened yet.");
    return { kind, id, lineKey };
  }
  if (kind === "registration_evidence" || kind === "document_request" || kind === "trial_record" || kind === "slot_milestone") return { kind, id };
  throw new DomainError("invalid", "That kind of file cannot be opened yet.");
}
