// Recording that someone outside a firm opened one of its files (docs/plan.md 4.3, T-028). Called by openFile just
// before the bytes are read, so a refusal here stops the file from opening. File opens are access events, not audit entries.
import { acting, canOpenLineFiles, canOpenRecordFiles, canOpenRequestFiles, canSeeApplication, registrationEvidenceViewer, type OpenDecision } from "../access";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { actorStamp, type ActorRef } from "../stamp";
import type { AccessEvent, Db, Id } from "../types";
import type { Command } from "./types";

export type FileAccessContext =
  | { kind: "registration_evidence"; id: Id }              // id = the firm document
  | { kind: "application_line"; id: Id; lineKey: string }  // id = the application; lineKey = the merged key of a checklist line
  | { kind: "document_request"; id: Id }                   // id = the request
  | { kind: "trial_record"; id: Id }                       // id = the record
  | { kind: "slot_milestone"; id: Id };                    // id = the slot request whose milestone evidence is opened

export interface LogFileAccessInput {
  /** What the file belongs to. */
  context: FileAccessContext;
  sha256: string;
  action: "open" | "download";
}

export interface LogFileAccessResult { logged: boolean; accessId?: Id }

const NOT_FOUND = "That file does not exist.";

/** What a successful access check found: who owns the file, what to call it, and whether the viewer is in the owning firm. */
export interface ResolvedFileAccess {
  a: NonNullable<ReturnType<typeof acting>>;
  c: Partial<FileAccessContext> & { kind?: string };
  firmId: Id;
  file: { sha256: string; name: string };
  label: string;
  ownFirm: boolean;
}

/**
 * The access check alone (no log): throws unless the signed-in person may open the file in this context. Used by logFileAccess and by the server before it sends the bytes.
 * The file name, the label and the owning firm come from the stored record, never from the input. A firm member opening
 * their own file is allowed and not logged. Anything the viewer may not even know exists (a draft, another facility's
 * application) answers "not found".
 */
export function resolveFileAccess(db: Db, actor: ActorRef | null | undefined, input: LogFileAccessInput): ResolvedFileAccess {
  const a = acting(db, actor);
  if (!a) throw new DomainError("forbidden", "Sign in first.");
  if (input?.action !== "open" && input?.action !== "download") throw new DomainError("invalid", "Say whether the file is opened or downloaded.");
  const c = input.context as Partial<FileAccessContext> & { kind?: string };
  const kinds = ["registration_evidence", "application_line", "document_request", "trial_record", "slot_milestone"];
  if (!c || !kinds.includes(c.kind ?? "") || typeof c.id !== "string") throw new DomainError("invalid", "That kind of file cannot be opened yet.");

  const allow = (d: OpenDecision | boolean): void => {
    if (d === true || (d !== false && d.ok)) return;
    throw new DomainError("forbidden", d === false ? "You cannot open this file." : d.reason);
  };

  let firmId: Id;
  let file: { sha256: string; name: string };
  let label: string;
  let ownFirm: boolean;

  if (c.kind === "registration_evidence") {
    const doc = db.firmDocuments.find((d) => d.id === c.id);
    const firm = doc ? db.orgs.find((o) => o.id === doc.firmId && o.kind === "firm") : undefined;
    if (!doc || !firm || firm.kind !== "firm" || !firm.evidenceDocIds.includes(doc.id) || doc.file.sha256 !== input.sha256) {
      throw new DomainError("not_found", NOT_FOUND);
    }
    const who = registrationEvidenceViewer(db, actor, firm.id);
    if (!who) throw new DomainError("forbidden", "You cannot open this file.");
    firmId = firm.id; file = { sha256: doc.file.sha256, name: doc.file.name };
    label = `Registration evidence: ${doc.title}`;
    ownFirm = who === "firm_member";
  } else if (c.kind === "application_line") {
    const lineKey = (c as { lineKey?: unknown }).lineKey;
    if (typeof lineKey !== "string" || !lineKey || lineKey.startsWith("request:")) throw new DomainError("invalid", "That kind of file cannot be opened yet.");
    const app = db.applications.find((x) => x.id === c.id);
    if (!app || !canSeeApplication(db, actor, app)) throw new DomainError("not_found", NOT_FOUND);
    const attached = app.responses[lineKey]?.files.find((f) => f.file.sha256 === input.sha256);
    if (!attached) throw new DomainError("not_found", NOT_FOUND);
    ownFirm = a.org.kind === "firm";
    // A draft has no bound checklist; only its own firm can see it, and that needs no line rules.
    const line = app.bound?.lines.find((l) => l.mergedKey === lineKey);
    if (!ownFirm) {
      if (!line) throw new DomainError("not_found", NOT_FOUND);
      allow(canOpenLineFiles(db, actor, app, line));
    }
    firmId = app.firmId; file = { sha256: attached.file.sha256, name: attached.file.name };
    label = `Application ${app.id}: ${line?.name ?? "checklist line"}`;
  } else if (c.kind === "document_request") {
    const req = db.docRequests.find((r) => r.id === c.id);
    const app = req ? db.applications.find((x) => x.id === req.applicationId) : undefined;
    if (!req || !app || !canSeeApplication(db, actor, app)) throw new DomainError("not_found", NOT_FOUND);
    const attached = req.thread.flatMap((m) => m.files).find((f) => f.file.sha256 === input.sha256);
    if (!attached) throw new DomainError("not_found", NOT_FOUND);
    allow(canOpenRequestFiles(db, actor, req));
    firmId = req.firmId; file = { sha256: attached.file.sha256, name: attached.file.name };
    label = `Request ${req.id}: ${req.what}`;
    ownFirm = a.org.kind === "firm";
  } else if (c.kind === "slot_milestone") {
    const slot = db.slotRequests.find((r) => r.id === c.id);
    const app = slot ? db.applications.find((x) => x.id === slot.applicationId) : undefined;
    const evidence = slot?.milestone.evidence;
    if (!slot || !app || !evidence || evidence.file.sha256 !== input.sha256 || !canSeeApplication(db, actor, app)) throw new DomainError("not_found", NOT_FOUND);
    firmId = slot.firmId; file = { sha256: evidence.file.sha256, name: evidence.file.name };
    label = `Milestone evidence for slot request ${slot.id}`;
    ownFirm = a.org.kind === "firm";
  } else {
    const rec = db.records.find((r) => r.id === c.id);
    if (!rec || !canOpenRecordFiles(db, actor, rec)) throw new DomainError("not_found", NOT_FOUND);
    const attached = rec.files.find((f) => f.file.sha256 === input.sha256);
    if (!attached) throw new DomainError("not_found", NOT_FOUND);
    firmId = rec.firmId; file = { sha256: attached.file.sha256, name: attached.file.name };
    label = `Trial record ${rec.id}`;
    ownFirm = a.org.kind === "firm";
  }

  return { a, c, firmId, file, label, ownFirm };
}

/**
 * Checks that the signed-in person may open the file and, when they are outside the owning firm, appends an access event.
 * The file name, the label and the owning firm come from the stored record, never from the input. A firm member opening
 * their own file is allowed and not logged. Anything the viewer may not even know exists (a draft, another facility's
 * application) answers "not found".
 */
export const logFileAccess: Command<LogFileAccessInput, LogFileAccessResult> = (db, ctx, input) => {
  const { a, c, firmId, file, label, ownFirm } = resolveFileAccess(db, ctx.actor, input);
  const fileContext: AccessEvent["context"] = { kind: c.kind as AccessEvent["context"]["kind"], id: c.id as Id, label };
  if (ownFirm) return { logged: false };

  const event: AccessEvent = {
    id: nextId(db, "ACX"), at: ctx.now, viewer: actorStamp(db, ctx.actor!),
    viewerKind: a.org.kind === "facility" ? "facility_staff" : "platform_admin", firmId,
    file, context: fileContext, action: input.action
  };
  db.accessLog.push(event);
  return { logged: true, accessId: event.id };
};
