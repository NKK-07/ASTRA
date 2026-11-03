// Recording that someone outside a firm opened one of its files (docs/plan.md 4.3, T-028). Called by openFile just
// before the bytes are read, so a refusal here stops the file from opening. File opens are access events, not audit entries.
import { acting, registrationEvidenceViewer } from "../access";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { actorStamp } from "../stamp";
import type { AccessEvent, Id } from "../types";
import type { Command } from "./types";

export interface LogFileAccessInput {
  /** What the file belongs to. Only registration evidence exists until applications arrive (M3). */
  context: { kind: "registration_evidence"; id: Id };
  sha256: string;
  action: "open" | "download";
}

export interface LogFileAccessResult { logged: boolean; accessId?: Id }

/**
 * Checks that the signed-in person may open the file and, when they are outside the owning firm, appends an access event.
 * The file name and the owning firm come from the stored record, never from the input. A firm member opening their own
 * file is allowed and not logged.
 */
export const logFileAccess: Command<LogFileAccessInput, LogFileAccessResult> = (db, ctx, input) => {
  const a = acting(db, ctx.actor);
  if (!a) throw new DomainError("forbidden", "Sign in first.");
  if (input?.action !== "open" && input?.action !== "download") throw new DomainError("invalid", "Say whether the file is opened or downloaded.");
  if (input.context?.kind !== "registration_evidence") throw new DomainError("invalid", "That kind of file cannot be opened yet.");

  const doc = db.firmDocuments.find((d) => d.id === input.context.id);
  const firm = doc ? db.orgs.find((o) => o.id === doc.firmId && o.kind === "firm") : undefined;
  if (!doc || !firm || firm.kind !== "firm" || !firm.evidenceDocIds.includes(doc.id) || doc.file.sha256 !== input.sha256) {
    throw new DomainError("not_found", "That file does not exist.");
  }
  const who = registrationEvidenceViewer(db, ctx.actor, firm.id);
  if (!who) throw new DomainError("forbidden", "You cannot open this file.");
  if (who === "firm_member") return { logged: false };

  const event: AccessEvent = {
    id: nextId(db, "ACX"), at: ctx.now, viewer: actorStamp(db, ctx.actor!), viewerKind: "platform_admin", firmId: firm.id,
    file: { sha256: doc.file.sha256, name: doc.file.name },
    context: { kind: "registration_evidence", id: doc.id, label: `Registration evidence: ${doc.title}` },
    action: input.action
  };
  db.accessLog.push(event);
  return { logged: true, accessId: event.id };
};
