// Checklist commands (docs/plan.md M2-10). A checklist layer is DATA owned by whoever the layer belongs to: the platform
// admin owns the platform layer, each facility owns its own. Every command acts for the layer of the organisation the
// person is signed in to, so none takes a layer id:
//   platform admin  -> the platform layer      (platform.edit_checklist)
//   facility owner / operator -> that facility's layer (facility.edit_checklist)
// Editing changes the DRAFT only. Firms never see a draft; publishing appends an immutable numbered version.
//
// Keys: lines are P-n (platform) or F-n (facility), questions Q-n, taken from the layer's counters and never reused.
// The editor sends the whole draft each time; a line that arrives without a key is new and gets the next one, a key
// the layer has never had is refused, and a question can be retired but never removed (an old condition may use it).
import {
  errorsOf, summariseChange, validateFacilityLayer, validatePlatformLayer,
  type ChecklistContent, type ChecklistLine, type ChecklistQuestion, type LineOverride, type RoleName
} from "../../core/checklist";
import { mapQuestionRefs, SELF_PREFIX, cleanLine, cleanOverride, cleanQuestion, parseDefinition } from "../checklistFile";
import { norm, tidy } from "../../core/norm";
import type { Condition } from "../../core/condition";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput } from "../files";
import { assertOwnFacilityCap, assertPlatformCap } from "../permissions";
import { STD_FACILITY_ROLES } from "../roles";
import { actorStamp } from "../stamp";
import type { ChecklistLayer, Db, FacilityOrg, FileRef } from "../types";
import type { Command, Ctx } from "./types";

export interface LineDraftInput {
  /** Present for a line that already exists in the draft or in a published version; absent for a new line. */
  key?: string;
  name: string; reason: string; type: ChecklistLine["type"]; declarationText?: string;
  requirement: ChecklistLine["requirement"]; stage: ChecklistLine["stage"]; condition: Condition;
  /** A file just chosen (with its unclassified tick), or the sha256 of the line's current template to keep it. */
  templateFile?: { sha256: string; name: string; size: number; mime: string; unclassified?: boolean } | null;
  validityCheckStage?: ChecklistLine["stage"];
  visibleToRoles?: RoleName[];
}
export interface QuestionDraftInput { key?: string; text: string; retired?: boolean }
export interface EditChecklistDraftInput { lines: LineDraftInput[]; questions: QuestionDraftInput[]; overrides?: LineOverride[] }

export const NO_CHANGES_MESSAGE = (v: number) => `Nothing has changed since version ${v}. Edit the draft first.`;
export const NOTHING_TO_DISCARD_MESSAGE = "There are no unpublished changes to discard.";

// ---------- which layer the person is working on ----------

interface Working { layer: ChecklistLayer; facility: FacilityOrg | null; prefix: "P" | "F"; label: string }

/** Checks the capability first (so a signed-out or foreign actor is refused before the input is read) and finds the layer. */
function workingLayer(db: Db, ctx: Ctx): Working {
  const org = ctx.actor?.orgId ? db.orgs.find((o) => o.id === ctx.actor!.orgId) : undefined;
  if (org?.kind === "platform") {
    assertPlatformCap(db, ctx.actor, "platform.edit_checklist");
    const layer = db.checklistLayers.find((l) => l.kind === "platform");
    if (!layer) throw new DomainError("not_found", "The platform checklist does not exist.");
    return { layer, facility: null, prefix: "P", label: "Platform default" };
  }
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_checklist");
  const layer = db.checklistLayers.find((l) => l.kind === "facility" && l.facilityId === facility.id);
  if (!layer) throw new DomainError("not_found", "This facility has no checklist yet.");
  return { layer, facility, prefix: "F", label: facility.name };
}

const latest = (layer: ChecklistLayer) => layer.versions[layer.versions.length - 1];
const asContent = (c: ChecklistContent): ChecklistContent => ({ lines: c.lines, questions: c.questions, overrides: c.overrides ?? [] });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Roles a line may be restricted to: the standard facility roles, and this facility's own. */
function allowedRoles(facility: FacilityOrg | null): Set<string> {
  return new Set<string>([...STD_FACILITY_ROLES, ...(facility?.customRoles.map((r) => r.key) ?? [])]);
}

function checkRoles(roles: RoleName[], allowed: Set<string>, where: string): RoleName[] {
  const out: RoleName[] = [];
  for (const r of roles) {
    if (!allowed.has(r)) throw new DomainError("invalid", `${where} can only be opened by ‘${r}’, which is not a role at this facility. Add the role under Staff first, or choose another.`);
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

/** The problems with a draft, as the same validators publish uses. Warnings (an override that points at nothing) do not count. */
function problems(db: Db, w: Working, content: ChecklistContent): string[] {
  if (w.layer.kind === "platform") return errorsOf(validatePlatformLayer(content));
  const platform = db.checklistLayers.find((l) => l.kind === "platform");
  const upper = platform && latest(platform) ? { platform: asContent(latest(platform)) } : {};
  return errorsOf(validateFacilityLayer(content, upper, { self: w.layer.id, platform: "platform" }));
}

function refuseIf(errors: string[]): void {
  if (errors.length) throw new DomainError("invalid", errors.slice(0, 5).join(" "));
}

// ---------- editChecklistDraft ----------

export const editChecklistDraft: Command<EditChecklistDraftInput, { lineKeys: string[]; questionKeys: string[] }> = (db, ctx, input) => {
  const w = workingLayer(db, ctx);
  const { layer } = w;
  if (!input || typeof input !== "object" || !Array.isArray(input.lines) || !Array.isArray(input.questions)) {
    throw new DomainError("invalid", "Send the whole draft: its lines and its questions.");
  }
  if (input.lines.length > 100) throw new DomainError("invalid", "A checklist can have at most 100 lines.");
  if (input.questions.length > 50) throw new DomainError("invalid", "A checklist can have at most 50 questions.");

  const everyContent = [layer.draft, ...layer.versions];
  const knownQuestions = new Map<string, string>();
  const knownLines = new Set<string>();
  for (const c of everyContent) {
    for (const q of c.questions) knownQuestions.set(q.key, q.text);
    for (const l of c.lines) knownLines.add(l.key);
  }

  // questions: new ones get a key; none may be dropped
  const questions: ChecklistQuestion[] = [];
  const seenQ = new Set<string>();
  input.questions.forEach((raw, i) => {
    const q = cleanQuestion(raw, i + 1, false);
    let key = q.key;
    if (key === "") key = `Q-${layer.nextQuestionNo++}`;
    else if (!knownQuestions.has(key)) throw new DomainError("invalid", `Question ${key} does not exist. New questions get their key from the app.`);
    if (seenQ.has(key)) throw new DomainError("invalid", `Question ${key} appears more than once.`);
    seenQ.add(key);
    questions.push({ key, text: tidy(q.text), ...(q.retired ? { retired: true } : {}) });
  });
  for (const [key, text] of knownQuestions) {
    if (!seenQ.has(key)) throw new DomainError("invalid", `Questions are retired, not removed: “${text}” is missing. Mark it as no longer used instead.`);
  }

  // lines
  const allowed = allowedRoles(w.facility);
  const lines: ChecklistLine[] = [];
  const seenL = new Set<string>();
  const existingByKey = new Map(layer.draft.lines.map((l) => [l.key, l]));
  input.lines.forEach((raw, i) => {
    const clean = cleanLine(raw, i + 1);
    const where = `Line ${i + 1}`;
    let key = clean.key;
    if (key === undefined || key === "") key = `${w.prefix}-${layer.nextLineNo++}`;
    else if (!knownLines.has(key)) throw new DomainError("invalid", `${where}: the key ${key} does not exist in this checklist. New lines get their key from the app.`);
    if (seenL.has(key)) throw new DomainError("invalid", `${where}: the key ${key} is used by two lines.`);
    seenL.add(key);

    const line: ChecklistLine = {
      key, name: tidy(clean.name), reason: clean.reason.trim(), type: clean.type, requirement: clean.requirement, stage: clean.stage,
      condition: clean.condition, visibleToRoles: checkRoles(clean.visibleToRoles, allowed, where)
    };
    if (clean.type === "declaration") line.declarationText = (clean.declarationText ?? "").trim();
    if (clean.validityCheckStage) line.validityCheckStage = clean.validityCheckStage;
    if (clean.templateFile) {
      const kept = existingByKey.get(key)?.templateFile;
      const tick = (raw as LineDraftInput).templateFile?.unclassified === true;
      line.templateFile = kept && kept.sha256 === clean.templateFile.sha256
        ? kept
        : fileRefFromInput({ ...clean.templateFile, unclassified: tick }, ctx.actor!.accountId, ctx.now);
    }
    lines.push(line);
  });

  // changes to platform lines (a facility only)
  const overrides: LineOverride[] = [];
  const rawOverrides = input.overrides ?? [];
  if (!Array.isArray(rawOverrides) || rawOverrides.length > 200) throw new DomainError("invalid", "Too many changes to platform lines.");
  const seenO = new Set<string>();
  rawOverrides.forEach((raw, i) => {
    const o = cleanOverride(raw, i + 1);
    const id = `${o.target.layer}:${o.target.key}`;
    if (seenO.has(id)) throw new DomainError("invalid", `Two changes were sent for the same platform line (${o.target.key}).`);
    seenO.add(id);
    if (o.visibleToRoles) o.visibleToRoles = checkRoles(o.visibleToRoles, allowed, `Change ${i + 1}`);
    overrides.push(o);
  });

  const content: ChecklistContent = { lines, questions, overrides };
  refuseIf(problems(db, w, content));
  layer.draft = content;
  return { lineKeys: lines.map((l) => l.key), questionKeys: questions.map((q) => q.key) };
};

// ---------- publishChecklist ----------

export interface PublishResult { version: number; summary: { added: number; changed: number; removed: number } }

/** Appends the draft as the next numbered version. Firms applying from now see it; submitted applications keep theirs (M3). */
export const publishChecklist: Command<void, PublishResult> = (db, ctx) => {
  const w = workingLayer(db, ctx);
  const { layer } = w;
  const previous = latest(layer);
  const change = summariseChange(previous ?? null, layer.draft);
  if (previous && change.identical) throw new DomainError("not_allowed_in_state", NO_CHANGES_MESSAGE(previous.version));
  refuseIf(problems(db, w, layer.draft));

  const version = (previous?.version ?? 0) + 1;
  layer.versions.push({ ...clone(asContent(layer.draft)), version, publishedAt: ctx.now, publishedBy: actorStamp(db, ctx.actor!) });
  appendAudit(db, ctx, "checklist.published", { kind: "checklist", id: layer.id }, { version, layer: w.label }, w.facility ? { facilityId: w.facility.id } : {});
  return { version, summary: { added: change.added, changed: change.changed, removed: change.removed } };
};

// ---------- discardChecklistDraft ----------

/** Puts the draft back to the last published version (or to empty before the first). */
export const discardChecklistDraft: Command<void> = (db, ctx) => {
  const { layer } = workingLayer(db, ctx);
  const previous = latest(layer);
  const base: ChecklistContent = previous ? clone(asContent(previous)) : { lines: [], questions: [], overrides: [] };
  if (summariseChange(base, layer.draft).identical) throw new DomainError("not_allowed_in_state", NOTHING_TO_DISCARD_MESSAGE);
  layer.draft = base;
};

// ---------- importChecklistDraft ----------

export interface ImportChecklistDraftInput {
  /** A parsed definition file (the template bytes were verified and stored in the browser before this runs, so they are not sent). */
  definition: unknown;
  /** The “This file is unclassified” tick; required when the file carries template files. */
  unclassified?: boolean;
}
export interface ImportResult { lines: number; questions: number; templates: number }

/**
 * Loads a definition file into the DRAFT. It replaces the draft's lines and overrides, adds the file's questions (a question
 * with the same wording as one already here is reused), assigns new keys to everything, and publishes nothing.
 */
export const importChecklistDraft: Command<ImportChecklistDraftInput, ImportResult> = (db, ctx, input) => {
  const w = workingLayer(db, ctx);
  const { layer } = w;
  const def = parseDefinition(input?.definition);
  const mine = layer.kind === "platform" ? "platform" : "facility";
  if (def.layerKind !== mine) {
    throw new DomainError("invalid", def.layerKind === "platform"
      ? "This file is a platform checklist. Only a platform admin can load it, into the platform checklist."
      : "This file is a facility checklist. It cannot be loaded into the platform checklist.");
  }

  const templates = new Set(def.templates.map((t) => t.sha256));
  const usesTemplates = def.lines.some((l) => l.templateFile);
  if (usesTemplates && input.unclassified !== true) throw new DomainError("invalid", "Tick “This file is unclassified” for the template files in this definition.");
  def.lines.forEach((l, i) => {
    if (l.templateFile && !templates.has(l.templateFile.sha256)) throw new DomainError("invalid", `Line ${i + 1} uses a template file that is not in the definition file.`);
  });

  // questions: reuse an existing question with the same wording, otherwise add under a new key
  const existing = layer.draft.questions;
  const questions: ChecklistQuestion[] = [...existing];
  const keyMap = new Map<string, string>();
  const seenFileKeys = new Set<string>();
  let added = 0;
  for (const q of def.questions) {
    if (seenFileKeys.has(q.key)) throw new DomainError("invalid", `Question ${q.key} appears more than once in the file.`);
    seenFileKeys.add(q.key);
    const same = q.retired ? undefined : questions.find((e) => !e.retired && norm(e.text) === norm(q.text));
    if (same) { keyMap.set(q.key, same.key); continue; }
    const key = `Q-${layer.nextQuestionNo++}`;
    questions.push({ key, text: tidy(q.text), ...(q.retired ? { retired: true } : {}) });
    keyMap.set(q.key, key);
    added++;
  }
  const remap = (qid: string): string => {
    if (!qid.startsWith(SELF_PREFIX)) return qid;
    const key = keyMap.get(qid.slice(SELF_PREFIX.length));
    return key ? `${layer.id}:${key}` : qid; // an unknown own question stays as written and fails validation below
  };

  const allowed = allowedRoles(w.facility);
  const lines: ChecklistLine[] = def.lines.map((l, i) => {
    const line: ChecklistLine = {
      key: `${w.prefix}-${layer.nextLineNo++}`, name: tidy(l.name), reason: l.reason.trim(), type: l.type, requirement: l.requirement, stage: l.stage,
      condition: mapQuestionRefs(l.condition, remap), visibleToRoles: checkRoles(l.visibleToRoles, allowed, `Line ${i + 1}`)
    };
    if (l.type === "declaration") line.declarationText = (l.declarationText ?? "").trim();
    if (l.validityCheckStage) line.validityCheckStage = l.validityCheckStage;
    if (l.templateFile) {
      const ref: FileRef = fileRefFromInput({ ...l.templateFile, unclassified: true }, ctx.actor!.accountId, ctx.now);
      line.templateFile = ref;
    }
    return line;
  });

  const overrides = def.overrides.map((o, i) => ({ ...o, ...(o.visibleToRoles ? { visibleToRoles: checkRoles(o.visibleToRoles, allowed, `Change ${i + 1}`) } : {}) }));
  const content: ChecklistContent = { lines, questions, overrides };
  refuseIf(problems(db, w, content));
  layer.draft = content;
  return { lines: lines.length, questions: added, templates: templates.size };
};
