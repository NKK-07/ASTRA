// Finds every stored file the database refers to (for backup, and to know which blobs are in use), and turns the
// file description a form sends into the FileRef a command stores.
import { MAX_FILE_BYTES } from "../core/filePolicy";
import { DomainError } from "./errors";
import type { AttachedFile, ChecklistContent, Db, FileRef, Id, ISODateTime } from "./types";

/**
 * What a form sends for a file it already fingerprinted and stored in this browser (FilePicker): plain JSON, no bytes.
 * `unclassified` is the "This file is unclassified" tick (T-087); a command refuses the file without it.
 */
export interface FileInput { sha256: string; name: string; size: number; mime: string; unclassified: boolean }

const SHA256_RE = /^[0-9a-f]{64}$/;
export const MAX_FILE_NAME_LENGTH = 200;
export const UNCLASSIFIED_REQUIRED_MESSAGE = "Tick “This file is unclassified” for every file. Do not upload classified material.";

/** Validates a file description from a command input and builds the stored FileRef, declared by `accountId` at `now`. */
export function fileRefFromInput(input: unknown, accountId: Id, now: ISODateTime): FileRef {
  const f = input as Partial<FileInput> | null;
  if (!f || typeof f !== "object") throw new DomainError("invalid", "A file is missing.");
  const name = typeof f.name === "string" ? f.name.trim() : "";
  if (!name) throw new DomainError("invalid", "A file has no name.");
  if (name.length > MAX_FILE_NAME_LENGTH) throw new DomainError("invalid", `A file name can be at most ${MAX_FILE_NAME_LENGTH} characters.`);
  if (typeof f.sha256 !== "string" || !SHA256_RE.test(f.sha256)) throw new DomainError("invalid", `${name} has no valid fingerprint. Choose it again.`);
  if (typeof f.size !== "number" || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > MAX_FILE_BYTES) {
    throw new DomainError("invalid", `${name} must be between 1 byte and 25 MB.`);
  }
  if (typeof f.mime !== "string" || f.mime.length > 100) throw new DomainError("invalid", `${name} has an unreadable file type.`);
  if (f.unclassified !== true) throw new DomainError("invalid", UNCLASSIFIED_REQUIRED_MESSAGE);
  return { sha256: f.sha256, name, size: f.size, mime: f.mime, declaredUnclassified: { accountId, at: now } };
}

/** Every FileRef in the database. The same file may appear more than once; callers dedupe by sha256. */
export function collectFileRefs(db: Db): FileRef[] {
  const out: FileRef[] = [];
  const attached = (a: AttachedFile[]) => { for (const x of a) out.push(x.file); };
  const content = (c: ChecklistContent) => { for (const l of c.lines) if (l.templateFile) out.push(l.templateFile); };

  for (const o of db.orgs) if (o.kind === "facility") out.push(o.authorisingLetter);
  for (const d of db.firmDocuments) out.push(d.file);
  for (const layer of db.checklistLayers) { content(layer.draft); for (const v of layer.versions) content(v); }
  for (const a of db.applications) {
    for (const r of Object.values(a.responses)) attached(r.files);
    if (a.bound) for (const l of a.bound.lines) if (l.templateFile) out.push(l.templateFile);
  }
  for (const r of db.docRequests) for (const m of r.thread) attached(m.files);
  for (const s of db.slotRequests) if (s.milestone.evidence) out.push(s.milestone.evidence.file);
  for (const r of db.records) for (const f of r.files) out.push(f.file);
  return out;
}
