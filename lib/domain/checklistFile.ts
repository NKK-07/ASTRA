// The checklist definition file (docs/plan.md M2-10): a layer's draft as one JSON file a facility or the platform admin can
// keep outside this browser, hand to another facility, or load into a draft. Pure: no storage, no clock, no bytes.
//
//   { format: "astratest-checklist", formatVersion: 1, layerKind, lines, questions, overrides,
//     templates: [{ sha256, mime, base64 }] }
//
// A file is hostile input. parseDefinition copies only the fields it knows into fresh objects, checks every type and
// size, limits how much of everything a file may hold, and never reads a key it was not told about, so extra or
// unusual properties (`__proto__`, `constructor`, deep nesting) change nothing. Meaning (is the condition valid, may this
// requirement be set, does the question exist) is checked afterwards by the same validators publish uses.
import { MAX_DEPTH, MAX_NODES, type Condition } from "../core/condition";
import {
  LINE_TYPES, MAX_LINES, MAX_QUESTIONS, REQUIREMENTS, STAGE_ORDER,
  type ChecklistQuestion, type LineOverride, type LineType, type Requirement, type RoleName, type Stage
} from "../core/checklist";
import { MAX_FILE_BYTES } from "../core/filePolicy";
import { DomainError } from "./errors";
import type { ChecklistLayer } from "./types";

export const DEFINITION_FORMAT = "astratest-checklist";
export const DEFINITION_FORMAT_VERSION = 1;
/** Longest file text (in characters) that will even be parsed. */
export const MAX_DEFINITION_CHARS = 64 * 1024 * 1024;
export const MAX_DEFINITION_OVERRIDES = 200;
/** Base64 of the largest allowed template file. */
export const MAX_BASE64_CHARS = Math.ceil(MAX_FILE_BYTES / 3) * 4;
/** Questions of the layer the file came from are written `self:Q-1`, so the file means the same in any layer. */
export const SELF_PREFIX = "self:";

const SHA256_RE = /^[0-9a-f]{64}$/;
const MAX_TEXT = 4000;   // generous per-field ceiling; the real limits (80, 300, 2000 ...) are checked by the layer validators
const MAX_KEY = 40;
const MAX_ROLES = 30;

export interface DefinitionTemplateRef { sha256: string; name: string; size: number; mime: string }
export interface DefinitionLine {
  /** The key in the layer it was exported from. Shown for reference; an import assigns new keys. */
  key?: string;
  name: string; reason: string; type: LineType; declarationText?: string;
  requirement: Requirement; stage: Stage; condition: Condition;
  templateFile?: DefinitionTemplateRef; validityCheckStage?: Stage;
  visibleToRoles: RoleName[];
}
export interface DefinitionTemplate { sha256: string; mime: string; base64?: string }
export interface DefinitionFile {
  format: typeof DEFINITION_FORMAT; formatVersion: typeof DEFINITION_FORMAT_VERSION;
  layerKind: "platform" | "facility";
  exportedAt?: string; title?: string;
  lines: DefinitionLine[]; questions: ChecklistQuestion[]; overrides: LineOverride[];
  templates: DefinitionTemplate[];
}

// ---------- building (export) ----------

/** Rewrites every question reference in a condition. Bounded, so a malformed stored condition cannot loop. */
export function mapQuestionRefs(c: Condition, f: (question: string) => string, depth = 0): Condition {
  if (!c || typeof c !== "object" || depth > 16) return c;
  switch (c.op) {
    case "answer": return { ...c, question: f(c.question) };
    case "not": return { ...c, arg: mapQuestionRefs(c.arg, f, depth + 1) };
    case "all":
    case "any": return { ...c, args: (c.args ?? []).map((a) => mapQuestionRefs(a, f, depth + 1)) };
    default: return c;
  }
}

/** The draft of a layer as a definition file, without the template bytes (the browser adds them from its file store). */
export function buildDefinition(layer: Pick<ChecklistLayer, "id" | "kind" | "draft">, title: string, now: string): DefinitionFile {
  const own = `${layer.id}:`;
  const toSelf = (q: string) => (q.startsWith(own) ? `${SELF_PREFIX}${q.slice(own.length)}` : q);
  const templates = new Map<string, DefinitionTemplate>();
  const lines: DefinitionLine[] = layer.draft.lines.map((l) => {
    const out: DefinitionLine = {
      key: l.key, name: l.name, reason: l.reason, type: l.type,
      ...(l.declarationText !== undefined ? { declarationText: l.declarationText } : {}),
      requirement: l.requirement, stage: l.stage, condition: mapQuestionRefs(l.condition, toSelf),
      ...(l.validityCheckStage ? { validityCheckStage: l.validityCheckStage } : {}),
      visibleToRoles: [...l.visibleToRoles]
    };
    if (l.templateFile) {
      out.templateFile = { sha256: l.templateFile.sha256, name: l.templateFile.name, size: l.templateFile.size, mime: l.templateFile.mime };
      if (!templates.has(l.templateFile.sha256)) templates.set(l.templateFile.sha256, { sha256: l.templateFile.sha256, mime: l.templateFile.mime });
    }
    return out;
  });
  return {
    format: DEFINITION_FORMAT, formatVersion: DEFINITION_FORMAT_VERSION, layerKind: layer.kind === "platform" ? "platform" : "facility",
    exportedAt: now, title,
    lines,
    questions: layer.draft.questions.map((q) => ({ key: q.key, text: q.text, ...(q.retired ? { retired: true } : {}) })),
    overrides: (layer.draft.overrides ?? []).map((o) => ({
      target: { layer: o.target.layer, key: o.target.key },
      ...(o.requirement ? { requirement: o.requirement } : {}), ...(o.visibleToRoles ? { visibleToRoles: [...o.visibleToRoles] } : {})
    })),
    templates: [...templates.values()]
  };
}

/** The same file without template bytes: what the importing command receives (the bytes were stored before dispatch). */
export function stripBase64(def: DefinitionFile): DefinitionFile {
  return { ...def, templates: def.templates.map((t) => ({ sha256: t.sha256, mime: t.mime })) };
}

// ---------- parsing (import) ----------

const bad = (message: string): never => { throw new DomainError("invalid", message); };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function text(v: unknown, where: string, max = MAX_TEXT): string {
  if (typeof v !== "string") return bad(`${where} must be text.`);
  if (v.length > max) return bad(`${where} is too long.`);
  return v;
}
function oneOf<T extends string>(v: unknown, list: readonly T[], where: string): T {
  if (typeof v !== "string" || !(list as readonly string[]).includes(v)) return bad(`${where} is not one of the allowed values.`);
  return v as T;
}
function roleList(v: unknown, where: string): RoleName[] {
  if (!Array.isArray(v) || v.length > MAX_ROLES) return bad(`${where}: the list of roles is not valid.`);
  return v.map((r) => {
    if (typeof r !== "string" || r.length < 1 || r.length > 80) return bad(`${where}: a role is not valid.`);
    return r as RoleName;
  });
}

/** Rebuilds a condition from known fields only, within the language's depth and size limits. */
function cleanCondition(c: unknown, where: string): Condition {
  let nodes = 0;
  const walk = (n: unknown, depth: number): Condition => {
    if (depth > MAX_DEPTH) return bad(`${where}: the condition is nested too deeply.`);
    if (++nodes > MAX_NODES) return bad(`${where}: the condition has too many parts.`);
    if (!isObj(n)) return bad(`${where}: the condition is not valid.`);
    switch (n.op) {
      case "always": return { op: "always" };
      case "fact": return { op: "fact", fact: text(n.fact, `${where}: a condition fact`, MAX_KEY) as never };
      case "in": {
        if (!Array.isArray(n.values) || n.values.length > 100) return bad(`${where}: a condition list is not valid.`);
        return { op: "in", fact: text(n.fact, `${where}: a condition fact`, MAX_KEY) as never, values: n.values.map((x) => text(x, `${where}: a condition value`, 200)) };
      }
      case "answer": {
        if (typeof n.equals !== "boolean") return bad(`${where}: an answer condition must say yes or no.`);
        return { op: "answer", question: text(n.question, `${where}: a condition question`, 200), equals: n.equals };
      }
      case "not": return { op: "not", arg: walk(n.arg, depth + 1) };
      case "all":
      case "any": {
        if (!Array.isArray(n.args) || n.args.length > 50) return bad(`${where}: a condition group is not valid.`);
        return { op: n.op, args: n.args.map((a) => walk(a, depth + 1)) };
      }
      default: return bad(`${where}: the condition is not valid.`);
    }
  };
  return walk(c, 1);
}

/** Rebuilds one line from known fields only (also used for the lines the editor sends). `n` is its position, for messages. */
export function cleanLine(raw: unknown, n: number): DefinitionLine {
  const where = `Line ${n}`;
  if (!isObj(raw)) return bad(`${where} is not valid.`);
  const out: DefinitionLine = {
    name: text(raw.name, `${where}: the name`), reason: text(raw.reason, `${where}: the reason`),
    type: oneOf(raw.type, LINE_TYPES, `${where}: the type`),
    requirement: oneOf(raw.requirement, REQUIREMENTS, `${where}: the requirement`),
    stage: oneOf(raw.stage, STAGE_ORDER, `${where}: when it is needed`),
    condition: cleanCondition(raw.condition, where),
    visibleToRoles: raw.visibleToRoles === undefined ? [] : roleList(raw.visibleToRoles, where)
  };
  if (raw.key !== undefined) out.key = text(raw.key, `${where}: the key`, MAX_KEY);
  if (raw.declarationText !== undefined) out.declarationText = text(raw.declarationText, `${where}: the declaration text`);
  if (raw.validityCheckStage !== undefined) out.validityCheckStage = oneOf(raw.validityCheckStage, STAGE_ORDER, `${where}: the validity check stage`);
  if (raw.templateFile !== undefined && raw.templateFile !== null) {
    const t = raw.templateFile;
    if (!isObj(t)) return bad(`${where}: the template file is not valid.`);
    const sha256 = text(t.sha256, `${where}: the template fingerprint`, 64);
    if (!SHA256_RE.test(sha256)) return bad(`${where}: the template fingerprint is not valid.`);
    const size = t.size;
    if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES) return bad(`${where}: the template file must be between 1 byte and 25 MB.`);
    out.templateFile = { sha256, name: text(t.name, `${where}: the template name`, 200), size, mime: text(t.mime, `${where}: the template type`, 100) };
  }
  return out;
}

/** Rebuilds one question. In a file the key is required; in an editor call a new question has none yet. */
export function cleanQuestion(q: unknown, n: number, keyRequired: boolean): ChecklistQuestion & { key: string } {
  if (!isObj(q)) return bad(`Question ${n} is not valid.`);
  const clean = { key: q.key === undefined && !keyRequired ? "" : text(q.key, `Question ${n}: the key`, MAX_KEY), text: text(q.text, `Question ${n}: the text`) } as ChecklistQuestion & { key: string };
  if (q.retired !== undefined) {
    if (typeof q.retired !== "boolean") bad(`Question ${n}: retired must be yes or no.`);
    if (q.retired) clean.retired = true;
  }
  return clean;
}

/** Rebuilds one change a facility makes to a platform line. */
export function cleanOverride(o: unknown, n: number): LineOverride {
  if (!isObj(o) || !isObj(o.target)) return bad(`Change ${n} to a platform line is not valid.`);
  const clean: LineOverride = {
    target: { layer: oneOf(o.target.layer, ["platform", "owner"] as const, `Change ${n}: the layer`), key: text(o.target.key, `Change ${n}: the line`, MAX_KEY) }
  };
  if (o.requirement !== undefined) clean.requirement = oneOf(o.requirement, REQUIREMENTS, `Change ${n}: the requirement`);
  if (o.visibleToRoles !== undefined) clean.visibleToRoles = roleList(o.visibleToRoles, `Change ${n}`);
  return clean;
}

/** Checks and copies an already-parsed definition. Throws DomainError("invalid") with a message the person can act on. */
export function parseDefinition(input: unknown): DefinitionFile {
  if (!isObj(input)) return bad("This is not a checklist definition file.");
  if (input.format !== DEFINITION_FORMAT) return bad("This is not an AstraTest checklist definition file.");
  if (input.formatVersion !== DEFINITION_FORMAT_VERSION) return bad("This definition file has a version this app does not read.");
  const layerKind = oneOf(input.layerKind, ["platform", "facility"] as const, "The checklist kind");
  const lines = input.lines, questions = input.questions, overrides = input.overrides ?? [], templates = input.templates ?? [];
  if (!Array.isArray(lines) || lines.length > MAX_LINES) return bad(`A checklist can have at most ${MAX_LINES} lines.`);
  if (!Array.isArray(questions) || questions.length > MAX_QUESTIONS) return bad(`A checklist can have at most ${MAX_QUESTIONS} questions.`);
  if (!Array.isArray(overrides) || overrides.length > MAX_DEFINITION_OVERRIDES) return bad("The file has too many changes to platform lines.");
  if (!Array.isArray(templates) || templates.length > MAX_LINES) return bad("The file has too many template files.");

  const out: DefinitionFile = {
    format: DEFINITION_FORMAT, formatVersion: DEFINITION_FORMAT_VERSION, layerKind,
    lines: lines.map((l, i) => cleanLine(l, i + 1)),
    questions: questions.map((q, i) => cleanQuestion(q, i + 1, true)),
    overrides: overrides.map((o, i) => cleanOverride(o, i + 1)),
    templates: templates.map((t, i) => {
      if (!isObj(t)) return bad(`Template ${i + 1} is not valid.`);
      const sha256 = text(t.sha256, `Template ${i + 1}: the fingerprint`, 64);
      if (!SHA256_RE.test(sha256)) return bad(`Template ${i + 1}: the fingerprint is not valid.`);
      const clean: DefinitionTemplate = { sha256, mime: text(t.mime, `Template ${i + 1}: the type`, 100) };
      if (t.base64 !== undefined) clean.base64 = text(t.base64, `Template ${i + 1}: the file contents`, MAX_BASE64_CHARS);
      return clean;
    })
  };
  if (input.exportedAt !== undefined && typeof input.exportedAt === "string") out.exportedAt = input.exportedAt.slice(0, 40);
  if (input.title !== undefined && typeof input.title === "string") out.title = input.title.slice(0, 200);
  return out;
}

/** Parses the text of a definition file. Refuses anything too large or that is not JSON. */
export function parseDefinitionText(textValue: string): DefinitionFile {
  if (typeof textValue !== "string" || textValue.length === 0) return bad("The file is empty.");
  if (textValue.length > MAX_DEFINITION_CHARS) return bad("This file is too large to be a checklist definition.");
  let json: unknown;
  try { json = JSON.parse(textValue); } catch { return bad("This file is not a checklist definition: it could not be read."); }
  return parseDefinition(json);
}
