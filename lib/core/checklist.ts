// The checklist merge engine (docs/plan.md 3.2). Pure: it takes the published content of up to three layers (platform
// defaults, owner defaults, the facility's own list) plus the document requests raised on one application, and returns
// the single list the firm sees, each line tagged with where it came from, when it is needed, and whether it applies.
//
// The checklist types live here (and are re-exported by lib/domain/types.ts) because lib/core may not import lib/domain.
import {
  describeCondition, evaluateCondition, inputKnown, inputsIn, validateCondition,
  type Condition, type ConditionFacts, type ConditionInput, type DescribeLabels
} from "./condition";

// ---------- types ----------

export type Stage = "apply" | "after_approval" | "before_trial" | "after_trial";
export const STAGE_ORDER: Stage[] = ["apply", "after_approval", "before_trial", "after_trial"];
/** How a stage reads to the firm (docs/plan.md 6.6, “when it is needed”). */
export const STAGE_LABELS: Record<Stage, string> = {
  apply: "When they apply", after_approval: "After you approve", before_trial: "Before the trial", after_trial: "After the trial"
};
export type LineType = "file" | "text" | "declaration" | "payment";
export type Requirement = "optional" | "waivable" | "required"; // tightness order, low to high
export type LayerKind = "platform" | "owner" | "facility";
export const LINE_TYPES: LineType[] = ["file", "text", "declaration", "payment"];
export const REQUIREMENTS: Requirement[] = ["optional", "waivable", "required"];

/** A facility role key: a standard role or `custom:<slug>`. The same union as FacilityRole in lib/domain/types.ts. */
export type RoleName = "facility_owner" | "operator" | "safety_officer" | "range_officer" | "qa_liaison" | "range_authority" | `custom:${string}`;

/** The shape of a stored file reference (the same fields as FileRef in lib/domain/types.ts). */
export interface TemplateFile {
  sha256: string; name: string; size: number; mime: string;
  declaredUnclassified: { accountId: string; at: string };
}

export interface ChecklistQuestion { key: string; text: string; retired?: boolean } // yes/no question shown to the firm; append-only per layer

export interface ChecklistLine {
  key: string;                    // "P-3" / "F-12"; never reused inside its layer
  name: string;
  reason: string;                 // shown to the firm
  type: LineType;
  declarationText?: string;       // required when type = "declaration"
  requirement: Requirement;
  stage: Stage;
  condition: Condition;
  templateFile?: TemplateFile;    // a form the firm downloads
  validityCheckStage?: Stage;     // stored and shown; not enforced in P0
  visibleToRoles: RoleName[];     // empty = every facility role; facility_owner always sees
}

export interface LineOverride {   // a lower layer tightening an upper layer's line
  target: { layer: "platform" | "owner"; key: string };
  requirement?: Requirement;      // only tighter than the target's; looser is refused at publish
  visibleToRoles?: RoleName[];    // facility layer only
}

export interface ChecklistContent { lines: ChecklistLine[]; questions: ChecklistQuestion[]; overrides: LineOverride[] }

export interface MergedLine extends ChecklistLine {
  mergedKey: string;              // `${layer}:${key}`, e.g. "platform:P-1"; requests are `request:${id}`
  source: LayerKind | "request";
  sourceLabel: string;            // "Platform default", "DRDO default", "<facility name>", "Request from Safety officer"
  sourceVersion: number;          // 0 for requests
  effectiveRequirement: Requirement; // after overrides
  overriddenBy?: string;          // "Tightened by <facility name> v2"
  applies: true | false | "unknown";
  inputs: ConditionInput[];       // the firm inputs this line's condition depends on (from inputsIn)
}

export interface LayerInput { kind: LayerKind; id: string; label: string; version: number; content: ChecklistContent }
export interface RequestInput { id: string; what: string; why: string; responseType: "file" | "text"; required: boolean; raisedByLabel: string; visibleToRoles: RoleName[] }

/** The parts of a firm's response that decide whether a line is satisfied (the domain LineResponse fits this). */
export interface ResponseLike {
  files?: readonly unknown[];
  text?: string;
  declaration?: unknown;
  waiver?: { decision?: { accepted: boolean } };
}

const LAYER_RANK: Record<LayerKind | "request", number> = { platform: 0, owner: 1, facility: 2, request: 3 };
const REQ_RANK: Record<Requirement, number> = { optional: 0, waivable: 1, required: 2 };
const stageIndex = (s: Stage): number => STAGE_ORDER.indexOf(s);

// ---------- merge ----------

/**
 * Builds the firm's list. Rules (3.2): published content only; a lower layer may tighten an upper line's requirement
 * (and the facility may narrow who can open it) but never drop or loosen it; requests become lines at the earliest
 * stage that is open; order is stage, then layer (platform, owner, facility, request), then position in the layer.
 */
export function mergeChecklist(args: {
  platform?: LayerInput; owner?: LayerInput; facility?: LayerInput; requests?: RequestInput[]; facts: ConditionFacts;
  /** Stages that are open now. Requests land on the earliest of these. Default: just "apply". */
  openedStages?: Stage[];
}): MergedLine[] {
  const layers = [args.platform, args.owner, args.facility].filter((l): l is LayerInput => !!l);
  const opened = (args.openedStages?.length ? args.openedStages : ["apply"]) as Stage[];
  const requestStage = STAGE_ORDER.find((s) => opened.includes(s)) ?? "apply";

  const out: { line: MergedLine; order: [number, number, number] }[] = [];
  for (const layer of layers) {
    const lower = layers.filter((l) => LAYER_RANK[l.kind] > LAYER_RANK[layer.kind]);
    layer.content.lines.forEach((line, position) => {
      let requirement = line.requirement;
      let visibleToRoles = line.visibleToRoles;
      let overriddenBy: string | undefined;
      for (const low of lower) {
        for (const o of low.content.overrides ?? []) {
          if (o.target.layer !== layer.kind || o.target.key !== line.key) continue;
          if (o.requirement && REQ_RANK[o.requirement] > REQ_RANK[requirement]) {
            requirement = o.requirement;
            overriddenBy = `Tightened by ${low.label} v${low.version}`;
          }
          if (low.kind === "facility" && o.visibleToRoles) visibleToRoles = o.visibleToRoles;
        }
      }
      const merged: MergedLine = {
        ...line, visibleToRoles,
        mergedKey: `${layer.kind}:${line.key}`, source: layer.kind, sourceLabel: layer.label, sourceVersion: layer.version,
        effectiveRequirement: requirement, ...(overriddenBy ? { overriddenBy } : {}),
        applies: evaluateCondition(line.condition, args.facts), inputs: inputsIn(line.condition)
      };
      out.push({ line: merged, order: [stageIndex(line.stage), LAYER_RANK[layer.kind], position] });
    });
  }
  (args.requests ?? []).forEach((r, position) => {
    const condition: Condition = { op: "always" };
    out.push({
      order: [stageIndex(requestStage), LAYER_RANK.request, position],
      line: {
        key: r.id, name: r.what, reason: r.why, type: r.responseType, requirement: r.required ? "required" : "optional",
        stage: requestStage, condition, visibleToRoles: r.visibleToRoles,
        mergedKey: `request:${r.id}`, source: "request", sourceLabel: `Request from ${r.raisedByLabel}`, sourceVersion: 0,
        effectiveRequirement: r.required ? "required" : "optional", applies: true, inputs: []
      }
    });
  });
  return out.sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.order[2] - b.order[2]).map((x) => x.line);
}

// ---------- validation ----------

/** validateFacilityLayer lists warnings (which do not block publishing) with this prefix; everything else is an error. */
export const WARNING_PREFIX = "Warning: ";
export const isWarning = (message: string): boolean => message.startsWith(WARNING_PREFIX);
export const errorsOf = (messages: string[]): string[] => messages.filter((m) => !isWarning(m));

export const MAX_LINES = 100;
export const MAX_QUESTIONS = 50;
export const MAX_LINE_NAME = 80;
export const MAX_LINE_REASON = 300;
export const MAX_QUESTION_TEXT = 200;
export const MAX_DECLARATION_TEXT = 2000;
const NO_QUESTION_CHECK = /refers to a question that does not exist/;

const requirementWords: Record<Requirement, string> = {
  optional: "made optional", waivable: "relaxed to “required unless you agree to skip it”", required: "made required"
};
const layerNoun: Record<"platform" | "owner", string> = { platform: "platform default", owner: "owner default" };

function checkContent(content: ChecklistContent, selfId: string, extraKnown: Set<string>, skipQuestionCheck: boolean): string[] {
  const errors: string[] = [];
  const push = (m: string) => { if (errors.length < 50) errors.push(m); };
  if (!content || !Array.isArray(content.lines) || !Array.isArray(content.questions) || !Array.isArray(content.overrides ?? [])) {
    return ["The checklist content is not valid."];
  }
  if (content.lines.length > MAX_LINES) push(`A checklist can have at most ${MAX_LINES} lines.`);
  if (content.questions.length > MAX_QUESTIONS) push(`A checklist can have at most ${MAX_QUESTIONS} questions.`);

  const known = new Set(extraKnown);
  const qKeys = new Set<string>();
  for (const q of content.questions) {
    if (!q || typeof q.key !== "string" || !q.key) { push("A question has no key."); continue; }
    if (qKeys.has(q.key)) push(`Question ${q.key} appears more than once.`);
    qKeys.add(q.key);
    known.add(`${selfId}:${q.key}`);
    const len = typeof q.text === "string" ? q.text.trim().length : 0;
    if (len < 1 || len > MAX_QUESTION_TEXT) push(`Question ${q.key} needs text of 1 to ${MAX_QUESTION_TEXT} characters.`);
  }

  const lineKeys = new Set<string>();
  for (const l of content.lines) {
    if (!l || typeof l.key !== "string" || !l.key) { push("A line has no key."); continue; }
    const where = `Line ${l.key}`;
    if (lineKeys.has(l.key)) push(`${where} appears more than once.`);
    lineKeys.add(l.key);
    const name = typeof l.name === "string" ? l.name.trim().length : 0;
    if (name < 1 || name > MAX_LINE_NAME) push(`${where}: the name must be 1 to ${MAX_LINE_NAME} characters.`);
    const reason = typeof l.reason === "string" ? l.reason.trim().length : 0;
    if (reason < 1 || reason > MAX_LINE_REASON) push(`${where}: the reason must be 1 to ${MAX_LINE_REASON} characters.`);
    if (!LINE_TYPES.includes(l.type)) push(`${where}: unknown type.`);
    if (l.type === "declaration") {
      const t = typeof l.declarationText === "string" ? l.declarationText.trim().length : 0;
      if (t < 1 || t > MAX_DECLARATION_TEXT) push(`${where}: a declaration needs its text (1 to ${MAX_DECLARATION_TEXT} characters).`);
    }
    if (!REQUIREMENTS.includes(l.requirement)) push(`${where}: unknown requirement.`);
    if (!STAGE_ORDER.includes(l.stage)) push(`${where}: unknown stage.`);
    if (l.validityCheckStage !== undefined && !STAGE_ORDER.includes(l.validityCheckStage)) push(`${where}: unknown validity check stage.`);
    if (!Array.isArray(l.visibleToRoles) || l.visibleToRoles.some((r) => typeof r !== "string")) push(`${where}: the roles that can open it are not valid.`);
    for (const m of validateCondition(l.condition, { knownQuestions: known })) {
      if (skipQuestionCheck && NO_QUESTION_CHECK.test(m)) continue;
      push(`${where}: ${m}`);
    }
  }
  return errors;
}

/** Errors for the platform layer's content. The platform layer has nothing above it, so it cannot carry overrides. */
export function validatePlatformLayer(content: ChecklistContent): string[] {
  const errors = checkContent(content, "platform", new Set(), false);
  if (Array.isArray(content?.overrides) && content.overrides.length > 0) errors.push("The platform layer cannot override another layer.");
  return errors;
}

/**
 * Errors (and warnings, see WARNING_PREFIX) for a facility layer's draft against the published layers above it.
 * Refuses to loosen an upper line; ignores (with a warning) an override whose target no longer exists.
 * `ids` names the layers so condition questions can be checked as `${layerId}:${questionKey}`; without it the
 * question-exists check is skipped and every other check still runs.
 */
export function validateFacilityLayer(
  content: ChecklistContent,
  upper: { platform?: ChecklistContent; owner?: ChecklistContent },
  ids?: { self: string; platform?: string; owner?: string }
): string[] {
  const known = new Set<string>();
  if (ids) {
    for (const q of upper.platform?.questions ?? []) known.add(`${ids.platform ?? "platform"}:${q.key}`);
    if (ids.owner) for (const q of upper.owner?.questions ?? []) known.add(`${ids.owner}:${q.key}`);
  }
  const errors = checkContent(content, ids?.self ?? "", known, !ids);
  if (!Array.isArray(content?.overrides)) return errors;
  for (const o of content.overrides) {
    const target = o?.target;
    const layerKind = target?.layer;
    if (layerKind !== "platform" && layerKind !== "owner") { errors.push("An override must point at a platform or owner line."); continue; }
    const line = upper[layerKind]?.lines.find((l) => l.key === target.key);
    if (!line) { errors.push(`${WARNING_PREFIX}The override of ${target.key} is ignored because that ${layerNoun[layerKind]} line no longer exists.`); continue; }
    if (o.requirement !== undefined) {
      if (!REQUIREMENTS.includes(o.requirement)) { errors.push(`The override of ‘${line.name}’ has an unknown requirement.`); continue; }
      if (REQ_RANK[o.requirement] < REQ_RANK[line.requirement]) {
        errors.push(`‘${line.name}’ is a ${layerNoun[layerKind]} and cannot be ${requirementWords[o.requirement]}`);
      }
    }
  }
  return errors;
}

// ---------- satisfied? ----------

/** Whether a response meets a line (rule 6). A pending skip request is its own state; a refused one falls back to the content. */
export function lineSatisfied(line: Pick<MergedLine, "type">, r: ResponseLike | undefined): "satisfied" | "waiver_pending" | "waived" | "missing" {
  if (r?.waiver && !r.waiver.decision) return "waiver_pending";
  if (r?.waiver?.decision?.accepted) return "waived";
  switch (line.type) {
    case "file":
    case "payment": return (r?.files?.length ?? 0) > 0 ? "satisfied" : "missing";
    case "text": return typeof r?.text === "string" && r.text.trim() !== "" ? "satisfied" : "missing";
    case "declaration": return r?.declaration ? "satisfied" : "missing";
    default: return "missing";
  }
}

// ---------- what blocks a submit ----------

/** The question a firm is asked for an input. Facts the system computes still get a prompt, in case one is missing. */
export const FACT_PROMPTS: Record<string, string> = {
  energetic_item: "Does the item contain energetic material?",
  funded_scheme: "Is this application under a funded scheme?",
  first_time_here: "Is this your first trial at this facility?",
  test_family: "Choose the tests",
  product_category: "Choose the product category",
  scheme: "Choose the scheme",
  firm_type: "Choose the type of firm"
};

export function inputPrompt(input: ConditionInput, labels?: Pick<DescribeLabels, "question">): string {
  return input.kind === "question" ? labels?.question(input.qid) ?? input.qid : FACT_PROMPTS[input.fact] ?? input.fact;
}

export interface Blocker { mergedKey: string; reason: string; input?: ConditionInput }

/**
 * Why a list cannot be submitted yet (rule 7). Only lines in an opened stage that apply are looked at; lines that
 * depend on something the firm has not said block with “Answer: …” and name the exact input; required lines block until
 * they are satisfied; skippable ones until they are provided or a skip is requested. Optional lines never block.
 * Request lines are answered through the request thread, not through responses, so they never block here.
 */
export function submitBlockers(
  lines: MergedLine[], responses: Record<string, ResponseLike>, openedStages: Stage[],
  opts: { facts?: ConditionFacts; labels?: Pick<DescribeLabels, "question"> } = {}
): Blocker[] {
  const out: Blocker[] = [];
  for (const line of lines) {
    if (line.source === "request" || !openedStages.includes(line.stage) || line.applies === false) continue;
    if (line.applies === "unknown") {
      const input = (opts.facts ? line.inputs.find((i) => !inputKnown(i, opts.facts!)) : undefined) ?? line.inputs[0];
      out.push({ mergedKey: line.mergedKey, reason: input ? `Answer: ${inputPrompt(input, opts.labels)}` : "Answer the questions this line depends on", ...(input ? { input } : {}) });
      continue;
    }
    const status = lineSatisfied(line, responses[line.mergedKey]);
    if (status === "satisfied" || status === "waived") continue;
    if (line.effectiveRequirement === "required") out.push({ mergedKey: line.mergedKey, reason: "Required" });
    else if (line.effectiveRequirement === "waivable" && status === "missing") out.push({ mergedKey: line.mergedKey, reason: "Provide it or request a waiver with a reason" });
  }
  return out;
}

// ---------- reading the list ----------

const yesNo = (v: boolean) => (v ? "Yes" : "No");

/** What the firm has already told us about one input, as a short sentence; null when nothing yet. */
function answeredSentence(input: ConditionInput, f: ConditionFacts, labels: DescribeLabels): string | null {
  if (!inputKnown(input, f)) return null;
  if (input.kind === "question") return `You answered ${yesNo(f.answers![input.qid])} to “${labels.question(input.qid)}”.`;
  switch (input.fact) {
    case "energetic_item": return `You said the item is ${f.energeticItem ? "" : "not "}energetic.`;
    case "funded_scheme": return `Your application is ${f.fundedScheme ? "" : "not "}under a funded scheme.`;
    case "first_time_here": return `This is ${f.firstTimeHere ? "" : "not "}your first trial here.`;
    case "test_family": return `Your tests are in: ${(f.testFamilies ?? []).join(", ") || "no family"}.`;
    case "product_category": return `Your product category is ${f.productCategory}.`;
    case "scheme": return `Your scheme is ${labels.value?.("scheme", String(f.scheme)) ?? f.scheme}.`;
    case "firm_type": return `Your firm type is ${labels.value?.("firm_type", String(f.firmType)) ?? f.firmType}.`;
  }
}

/**
 * Why a line is on the list, or why it is not: “Needed for every application.”, “Applies because the item is
 * energetic.”, “Applies only if the item is energetic. You said the item is not energetic.”
 */
export function applicabilityReason(line: MergedLine, facts: ConditionFacts, labels: DescribeLabels): string {
  if (line.condition.op === "always") return line.source === "request" ? "Asked of you by the facility." : "Needed for every application.";
  const when = describeCondition(line.condition, labels);
  if (line.applies === true) return `Applies because ${when}.`;
  if (line.applies === "unknown") return `Applies only if ${when}. Answer the question to find out.`;
  const told = line.inputs.map((i) => answeredSentence(i, facts, labels)).filter((s): s is string => !!s);
  return [`Applies only if ${when}.`, ...told].join(" ");
}

export interface SplitLines { needed: MergedLine[]; pending: MergedLine[]; doesNotApply: MergedLine[] }

/** needed = applies; pending = depends on an unanswered input; doesNotApply = the “does not apply to your application” list. */
export function splitByApplicability(lines: MergedLine[]): SplitLines {
  const r: SplitLines = { needed: [], pending: [], doesNotApply: [] };
  for (const l of lines) (l.applies === true ? r.needed : l.applies === false ? r.doesNotApply : r.pending).push(l);
  return r;
}

/** The “does not apply” list with each line’s reason. */
export function doesNotApplyList(lines: MergedLine[], facts: ConditionFacts, labels: DescribeLabels): { line: MergedLine; reason: string }[] {
  return lines.filter((l) => l.applies === false).map((line) => ({ line, reason: applicabilityReason(line, facts, labels) }));
}

/** Lines grouped by the stage they are needed at, in stage order (empty stages are present with an empty list). */
export function groupByStage(lines: MergedLine[]): Record<Stage, MergedLine[]> {
  const r: Record<Stage, MergedLine[]> = { apply: [], after_approval: [], before_trial: [], after_trial: [] };
  for (const l of lines) r[l.stage].push(l);
  return r;
}

// ---------- words for the editor, the preview and the print view (M2-11, M2-12) ----------

/** What kind of answer a line asks for (plan 6.6). */
export const TYPE_LABELS: Record<LineType, string> = {
  file: "A file", text: "A written answer", declaration: "A declaration to accept", payment: "Proof of payment"
};
/** How a requirement reads to the person writing the checklist. */
export const REQUIREMENT_EDITOR_LABELS: Record<Requirement, string> = {
  required: "Required", waivable: "Required unless you agree to skip it", optional: "Optional"
};
/** How a requirement reads to the firm. */
export const REQUIREMENT_FIRM_LABELS: Record<Requirement, string> = {
  required: "Required", waivable: "You can ask to skip this", optional: "Optional"
};

/** Requirements stricter than this one, loosest first. */
export function stricterThan(r: Requirement): Requirement[] {
  return REQUIREMENTS.filter((x) => REQ_RANK[x] > REQ_RANK[r]);
}

/** After “Firms ... when they apply”: the stage in the words of the sentence preview. */
const STAGE_PHRASE: Record<Stage, string> = {
  apply: "when they apply", after_approval: "after the application is approved", before_trial: "before the trial", after_trial: "after the trial"
};

function actionPhrase(line: Pick<ChecklistLine, "type" | "name">): string {
  switch (line.type) {
    case "file": return `upload ${line.name}`;
    case "text": return `write an answer for ${line.name}`;
    case "declaration": return `accept the declaration ${line.name}`;
    case "payment": return `upload proof of payment for ${line.name}`;
    default: return line.name;
  }
}

/**
 * One plain sentence for a line, shown under it in the editor: “Firms using a funded scheme must upload Sanction letter
 * when they apply.” A condition the sentence has no short form for reads “If the item is energetic and ..., firms must ...”.
 */
export function lineSentence(line: Pick<ChecklistLine, "type" | "name" | "requirement" | "stage" | "condition">, labels: DescribeLabels): string {
  const c = line.condition;
  let subject = "Firms";
  let prefix = "";
  if (c?.op === "fact" && c.fact === "funded_scheme") subject = "Firms using a funded scheme";
  else if (c?.op === "fact" && c.fact === "energetic_item") subject = "Firms with an energetic item";
  else if (c?.op === "fact" && c.fact === "first_time_here") subject = "Firms on their first trial here";
  else if (c && c.op !== "always") prefix = `If ${describeCondition(c, labels)}, `;
  const modal = line.requirement === "optional" ? "may" : "must";
  const tail = line.requirement === "waivable" ? " (or ask the facility to skip it)" : "";
  const sentence = `${subject} ${modal} ${actionPhrase(line)}${tail} ${STAGE_PHRASE[line.stage] ?? ""}`.replace(/\s+$/, "");
  const text = prefix ? `${prefix}${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}` : sentence;
  return `${text}.`;
}

// ---------- what changed between two versions (M2-10 publish summary) ----------

const REQ_KEYS = ["name", "reason", "type", "declarationText", "requirement", "stage", "condition", "validityCheckStage", "visibleToRoles"] as const;

/** A canonical text for a line, ignoring who stamped its template and when, so only real changes count. */
function lineFingerprint(l: ChecklistLine): string {
  const stable = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(stable);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, stable(x)]));
    return v;
  };
  const base: Record<string, unknown> = {};
  for (const k of REQ_KEYS) if (l[k] !== undefined) base[k] = l[k];
  base.template = l.templateFile?.sha256 ?? null;
  return JSON.stringify(stable(base));
}

export interface ChangeSummary {
  added: number; changed: number; removed: number;
  /** Names, for the confirm dialog. */
  names: { added: string[]; changed: string[]; removed: string[] };
  questionsAdded: number; questionsChanged: number; overridesChanged: number;
  /** True when nothing differs at all (lines, questions and overrides). */
  identical: boolean;
}

/** What publishing `next` changes compared with the last published content (`prev`, or null before the first version). */
export function summariseChange(prev: ChecklistContent | null | undefined, next: ChecklistContent): ChangeSummary {
  const before = new Map((prev?.lines ?? []).map((l) => [l.key, l]));
  const after = new Map(next.lines.map((l) => [l.key, l]));
  const names = { added: [] as string[], changed: [] as string[], removed: [] as string[] };
  for (const [k, l] of after) {
    const old = before.get(k);
    if (!old) names.added.push(l.name);
    else if (lineFingerprint(old) !== lineFingerprint(l)) names.changed.push(l.name);
  }
  for (const [k, l] of before) if (!after.has(k)) names.removed.push(l.name);

  const qBefore = new Map((prev?.questions ?? []).map((q) => [q.key, q]));
  let questionsAdded = 0, questionsChanged = 0;
  for (const q of next.questions) {
    const old = qBefore.get(q.key);
    if (!old) questionsAdded++;
    else if (old.text !== q.text || !!old.retired !== !!q.retired) questionsChanged++;
  }
  const ovKey = (o: LineOverride) => JSON.stringify([o.target.layer, o.target.key, o.requirement ?? null, o.visibleToRoles ?? null]);
  const ovBefore = new Set((prev?.overrides ?? []).map(ovKey));
  const ovAfter = new Set((next.overrides ?? []).map(ovKey));
  let overridesChanged = 0;
  for (const k of ovAfter) if (!ovBefore.has(k)) overridesChanged++;
  for (const k of ovBefore) if (!ovAfter.has(k)) overridesChanged++;

  const added = names.added.length, changed = names.changed.length, removed = names.removed.length;
  const sameOrder = JSON.stringify((prev?.lines ?? []).map((l) => l.key)) === JSON.stringify(next.lines.map((l) => l.key));
  return {
    added, changed, removed, names, questionsAdded, questionsChanged, overridesChanged,
    identical: !!prev && added + changed + removed + questionsAdded + questionsChanged + overridesChanged === 0 && sameOrder && qBefore.size === next.questions.length
  };
}
