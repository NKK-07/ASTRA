// Checklist definition files in the browser (docs/plan.md M2-10, M2-12): building the file to download, and reading a file
// someone gave us. The pure parts (format, limits, field checks) are in lib/domain/checklistFile.ts; this file adds the
// template bytes, which live in the browser's file store.
import { MAX_FILE_BYTES } from "../core/filePolicy";
import { sha256Hex } from "../core/sha256";
import {
  MAX_BASE64_CHARS, MAX_DEFINITION_CHARS, parseDefinitionText, stripBase64, type DefinitionFile
} from "../domain/checklistFile";
import { DomainError } from "../domain/errors";
import { base64Pieces, decodeBase64 } from "./backup";
import { getBlob, putBytes } from "./blobs";
import { formatSize } from "./format";

export const MISSING_TEMPLATE_MESSAGE = "A template file in this checklist is not stored in this browser, so it cannot be put in the definition file. Add the template again.";

/**
 * The file to download: the definition (from exportDefinition) plus the bytes of each template, base64, built from parts
 * so a few large templates never need one giant string. Returns a Blob of type application/json.
 */
export async function buildDefinitionBlob(def: DefinitionFile, opts: { name?: string } = {}): Promise<Blob> {
  const parts: BlobPart[] = [];
  const { templates, ...rest } = def;
  const head = JSON.stringify(rest);
  parts.push(`${head.slice(0, -1)},"templates":[`);
  let written = 0;
  for (const t of templates) {
    const stored = await getBlob(t.sha256, opts);
    if (!stored) throw new DomainError("not_found", MISSING_TEMPLATE_MESSAGE);
    const bytes = new Uint8Array(stored.bytes);
    parts.push(`${written ? "," : ""}{"sha256":"${t.sha256}","mime":${JSON.stringify(t.mime)},"base64":"`);
    for (const piece of base64Pieces(bytes)) parts.push(piece);
    parts.push('"}');
    written++;
  }
  parts.push("]}");
  return new Blob(parts, { type: "application/json" });
}

export interface PreparedImport {
  /** The definition without template bytes: what importChecklistDraft receives. */
  definition: DefinitionFile;
  /** Template files, verified against their fingerprints, ready to store. */
  blobs: { sha256: string; mime: string; bytes: Uint8Array }[];
  lines: number;
  questions: number;
  templates: number;
}

export const TEMPLATE_MISMATCH_MESSAGE = "A template file in this definition does not match its fingerprint. The file is damaged or was changed. Nothing was loaded.";

/**
 * Reads and checks a definition file before anything is stored or changed: size, JSON, every field, and for each template
 * that its bytes decode and hash to the fingerprint the file claims. Nothing is written here.
 */
export async function prepareImport(file: { size: number; text(): Promise<string> }): Promise<PreparedImport> {
  if (file.size > MAX_DEFINITION_CHARS * 2) throw new DomainError("invalid", `This file is ${formatSize(file.size)}, too large to be a checklist definition.`);
  const text = await file.text();
  const def = parseDefinitionText(text); // size, JSON and field limits
  const blobs: PreparedImport["blobs"] = [];
  for (const t of def.templates) {
    if (typeof t.base64 !== "string" || t.base64 === "") throw new DomainError("invalid", "A template file in this definition has no contents.");
    if (t.base64.length > MAX_BASE64_CHARS) throw new DomainError("invalid", "A template file in this definition is larger than 25 MB.");
    let bytes: Uint8Array;
    try { bytes = decodeBase64(t.base64); } catch { throw new DomainError("invalid", TEMPLATE_MISMATCH_MESSAGE); }
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) throw new DomainError("invalid", "A template file in this definition is empty or larger than 25 MB.");
    if ((await sha256Hex(bytes)) !== t.sha256) throw new DomainError("invalid", TEMPLATE_MISMATCH_MESSAGE);
    blobs.push({ sha256: t.sha256, mime: t.mime, bytes });
  }
  // a line's template must be one of the verified templates, with the size the bytes really have
  const bySha = new Map(blobs.map((b) => [b.sha256, b]));
  def.lines.forEach((l, i) => {
    if (!l.templateFile) return;
    const b = bySha.get(l.templateFile.sha256);
    if (!b) throw new DomainError("invalid", `Line ${i + 1} uses a template file that is not in the definition file.`);
    if (b.bytes.length !== l.templateFile.size) throw new DomainError("invalid", `Line ${i + 1}: the template file is not the size the definition says.`);
  });
  return { definition: stripBase64(def), blobs, lines: def.lines.length, questions: def.questions.length, templates: blobs.length };
}

/** Stores the verified template files in this browser (a no-op for any it already holds). Run before the import command. */
export async function storeTemplates(p: PreparedImport, opts: { name?: string } = {}): Promise<void> {
  for (const b of p.blobs) {
    const stored = await putBytes(b.bytes, b.mime, opts);
    if (stored.sha256 !== b.sha256) throw new DomainError("invalid", TEMPLATE_MISMATCH_MESSAGE);
  }
}
