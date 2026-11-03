// The checklist condition language (docs/plan.md 3.1): a small JSON tree built by a form, stored as data and
// evaluated by a switch statement. There is no text parser, no eval and no Function anywhere in this file.
// Evaluation is three-valued (Kleene logic): a condition that depends on something the firm has not said yet is
// "unknown", never silently true or false.
import { norm } from "./norm";
import type { FirmType, SchemeId } from "./reference";

export type BoolFact = "funded_scheme" | "energetic_item" | "first_time_here";
export type SetFact = "test_family" | "product_category" | "scheme" | "firm_type";
export type Condition =
  | { op: "always" }
  | { op: "fact"; fact: BoolFact }
  | { op: "in"; fact: SetFact; values: string[] }
  | { op: "answer"; question: string; equals: boolean }
  | { op: "not"; arg: Condition }
  | { op: "all"; args: Condition[] }
  | { op: "any"; args: Condition[] };

export type Tri = true | false | "unknown";
export type ConditionInput = { kind: "question"; qid: string } | { kind: "fact"; fact: BoolFact | SetFact };

/** What is known about an application when its conditions are evaluated. A missing field means "not said yet". */
export interface ConditionFacts {
  fundedScheme?: boolean; energeticItem?: boolean; firstTimeHere?: boolean;
  testFamilies?: string[]; productCategory?: string; scheme?: SchemeId; firmType?: FirmType;
  answers?: Record<string, boolean>; // key: `${layerId}:${questionKey}`
}

export const BOOL_FACTS: readonly BoolFact[] = ["funded_scheme", "energetic_item", "first_time_here"];
export const SET_FACTS: readonly SetFact[] = ["test_family", "product_category", "scheme", "firm_type"];

// ---------- limits (3.1, "Validation") ----------
export const MAX_DEPTH = 4;
export const MAX_NODES = 25;
export const MAX_VALUES = 20;
export const MAX_VALUE_LENGTH = 80;
export const MAX_ARGS = 10;
/** The evaluator stops descending here even for data that was never validated, so a hostile tree cannot overflow the stack. */
const EVAL_DEPTH_GUARD = 16;

// ---------- evaluation ----------

const not3 = (t: Tri): Tri => (t === "unknown" ? "unknown" : !t);

function factValue(fact: BoolFact, f: ConditionFacts): boolean | undefined {
  switch (fact) {
    case "funded_scheme": return f.fundedScheme;
    case "energetic_item": return f.energeticItem;
    case "first_time_here": return f.firstTimeHere;
    default: return undefined;
  }
}

function setMembership(fact: SetFact, values: string[], f: ConditionFacts): Tri {
  const wanted = new Set(values.map(norm));
  switch (fact) {
    case "test_family": {
      if (!Array.isArray(f.testFamilies)) return "unknown";
      return f.testFamilies.some((x) => wanted.has(norm(x)));
    }
    case "product_category": return f.productCategory === undefined ? "unknown" : wanted.has(norm(f.productCategory));
    case "scheme": return f.scheme === undefined ? "unknown" : wanted.has(norm(f.scheme));
    case "firm_type": return f.firmType === undefined ? "unknown" : wanted.has(norm(f.firmType));
    default: return "unknown";
  }
}

/** True, false, or "unknown" when the answer depends on a fact that has not been given. */
export function evaluateCondition(c: Condition, f: ConditionFacts, depth = 0): Tri {
  if (depth > EVAL_DEPTH_GUARD || !c || typeof c !== "object") return "unknown";
  switch (c.op) {
    case "always": return true;
    case "fact": {
      const v = factValue(c.fact, f);
      return v === undefined ? "unknown" : v;
    }
    case "in": return Array.isArray(c.values) ? setMembership(c.fact, c.values, f) : "unknown";
    case "answer": {
      const v = f.answers?.[c.question];
      return typeof v === "boolean" ? v === c.equals : "unknown";
    }
    case "not": return not3(evaluateCondition(c.arg, f, depth + 1));
    case "all": {
      if (!Array.isArray(c.args)) return "unknown";
      let unknown = false;
      for (const a of c.args) {
        const t = evaluateCondition(a, f, depth + 1);
        if (t === false) return false;
        if (t === "unknown") unknown = true;
      }
      return unknown ? "unknown" : true;
    }
    case "any": {
      if (!Array.isArray(c.args)) return "unknown";
      let unknown = false;
      for (const a of c.args) {
        const t = evaluateCondition(a, f, depth + 1);
        if (t === true) return true;
        if (t === "unknown") unknown = true;
      }
      return unknown ? "unknown" : false;
    }
    default: return "unknown";
  }
}

// ---------- validation ----------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Checks a condition read from storage, a file or the builder. [] means valid. Extra properties are ignored.
 * `knownQuestions` holds `${layerId}:${questionKey}` for the questions this condition may refer to, retired ones included.
 * Never throws and never recurses past MAX_DEPTH, whatever it is given.
 */
export function validateCondition(c: unknown, opts: { knownQuestions: Set<string> }): string[] {
  const errors: string[] = [];
  let nodes = 0;
  let tooBig = false;
  const add = (m: string) => { if (errors.length < 10 && !errors.includes(m)) errors.push(m); };

  const walk = (node: unknown, depth: number): void => {
    if (tooBig) return;
    if (depth > MAX_DEPTH) { add(`Conditions can be nested at most ${MAX_DEPTH} levels deep.`); tooBig = true; return; }
    nodes++;
    if (nodes > MAX_NODES) { add(`A condition can have at most ${MAX_NODES} parts.`); tooBig = true; return; }
    if (!isObj(node)) { add("A condition part is missing or is not an object."); return; }
    switch (node.op) {
      case "always": return;
      case "fact":
        if (typeof node.fact !== "string" || !(BOOL_FACTS as readonly string[]).includes(node.fact)) add(`Unknown fact ${JSON.stringify(node.fact)}.`);
        return;
      case "in": {
        if (typeof node.fact !== "string" || !(SET_FACTS as readonly string[]).includes(node.fact)) add(`Unknown fact ${JSON.stringify(node.fact)}.`);
        const v = node.values;
        if (!Array.isArray(v) || v.length < 1 || v.length > MAX_VALUES) { add(`An “is one of” condition needs 1 to ${MAX_VALUES} values.`); return; }
        for (const x of v) {
          const len = typeof x === "string" ? x.trim().length : 0;
          if (len < 1 || len > MAX_VALUE_LENGTH) { add(`Each value must be 1 to ${MAX_VALUE_LENGTH} characters.`); break; }
        }
        return;
      }
      case "answer":
        if (typeof node.question !== "string" || !opts.knownQuestions.has(node.question)) add(`The condition refers to a question that does not exist (${JSON.stringify(node.question)}).`);
        if (typeof node.equals !== "boolean") add("An answer condition must say yes or no.");
        return;
      case "not":
        walk(node.arg, depth + 1);
        return;
      case "all":
      case "any": {
        const a = node.args;
        if (!Array.isArray(a) || a.length < 1 || a.length > MAX_ARGS) { add(`“${node.op === "all" ? "All of" : "Any of"}” needs 1 to ${MAX_ARGS} parts.`); return; }
        for (const x of a) walk(x, depth + 1);
        return;
      }
      default:
        add(`Unknown condition ${JSON.stringify(node.op)}.`);
    }
  };

  try { walk(c, 1); } catch { add("The condition could not be read."); }
  return errors;
}

// ---------- the firm inputs a condition depends on ----------

/** Every question and fact the condition reads, once each, in the order first met. Lets a blocker name the exact input. */
export function inputsIn(c: Condition): ConditionInput[] {
  const out: ConditionInput[] = [];
  const seen = new Set<string>();
  const push = (i: ConditionInput) => {
    const key = i.kind === "question" ? `q:${i.qid}` : `f:${i.fact}`;
    if (!seen.has(key)) { seen.add(key); out.push(i); }
  };
  const walk = (node: Condition, depth: number): void => {
    if (!node || typeof node !== "object" || depth > EVAL_DEPTH_GUARD) return;
    switch (node.op) {
      case "fact": push({ kind: "fact", fact: node.fact }); return;
      case "in": push({ kind: "fact", fact: node.fact }); return;
      case "answer": push({ kind: "question", qid: node.question }); return;
      case "not": walk(node.arg, depth + 1); return;
      case "all":
      case "any": if (Array.isArray(node.args)) for (const a of node.args) walk(a, depth + 1); return;
      default: return;
    }
  };
  walk(c, 0);
  return out;
}

/** Whether the facts say anything about this input yet. */
export function inputKnown(input: ConditionInput, f: ConditionFacts): boolean {
  if (input.kind === "question") return typeof f.answers?.[input.qid] === "boolean";
  switch (input.fact) {
    case "funded_scheme": return f.fundedScheme !== undefined;
    case "energetic_item": return f.energeticItem !== undefined;
    case "first_time_here": return f.firstTimeHere !== undefined;
    case "test_family": return Array.isArray(f.testFamilies);
    case "product_category": return f.productCategory !== undefined;
    case "scheme": return f.scheme !== undefined;
    case "firm_type": return f.firmType !== undefined;
  }
}

// ---------- English ----------

export interface DescribeLabels {
  /** Text of a question, given `${layerId}:${questionKey}`. */
  question: (qid: string) => string;
  /** Optional nicer name for a value of a set fact, for example scheme "idex" -> "iDEX". */
  value?: (fact: SetFact, value: string) => string;
}

const FACT_PHRASE: Record<BoolFact, { yes: string; no: string }> = {
  funded_scheme: { yes: "the application is under a funded scheme", no: "the application is not under a funded scheme" },
  energetic_item: { yes: "the item is energetic", no: "the item is not energetic" },
  first_time_here: { yes: "it is the firm’s first trial at this facility", no: "it is not the firm’s first trial at this facility" }
};
const SET_NOUN: Record<SetFact, string> = {
  test_family: "test family", product_category: "product category", scheme: "scheme", firm_type: "firm type"
};

function joinWords(words: string[], word: "or" | "nor"): string {
  if (words.length <= 1) return words[0] ?? "";
  if (words.length === 2) return `${words[0]} ${word} ${words[1]}`;
  return `${words.slice(0, -1).join(", ")} ${word} ${words[words.length - 1]}`;
}

/** A condition as one English phrase, for example “the item is energetic and test family is rocket or fuze”. */
export function describeCondition(c: Condition, labels: DescribeLabels): string {
  const values = (fact: SetFact, vs: string[]) => vs.map((v) => labels.value?.(fact, v) ?? v);
  const text = (node: Condition, depth: number): { s: string; compound: boolean } => {
    if (!node || typeof node !== "object" || depth > EVAL_DEPTH_GUARD) return { s: "an unreadable condition", compound: false };
    switch (node.op) {
      case "always": return { s: "Always", compound: false };
      case "fact": return { s: FACT_PHRASE[node.fact]?.yes ?? String(node.fact), compound: false };
      case "in": return { s: `${SET_NOUN[node.fact] ?? node.fact} is ${joinWords(values(node.fact, node.values ?? []), "or")}`, compound: false };
      case "answer": return { s: `“${labels.question(node.question)}” is ${node.equals ? "yes" : "no"}`, compound: false };
      case "not": {
        const a = node.arg;
        if (a?.op === "fact") return { s: FACT_PHRASE[a.fact]?.no ?? `not ${a.fact}`, compound: false };
        if (a?.op === "in") {
          const vs = values(a.fact, a.values ?? []);
          const noun = SET_NOUN[a.fact] ?? a.fact;
          return { s: vs.length === 1 ? `${noun} is not ${vs[0]}` : `${noun} is neither ${joinWords(vs, "nor")}`, compound: false };
        }
        if (a?.op === "answer") return { s: `“${labels.question(a.question)}” is ${a.equals ? "no" : "yes"}`, compound: false };
        if (a?.op === "always") return { s: "Never", compound: false };
        if (a?.op === "not") return text(a.arg, depth + 1);
        return { s: `not (${text(a, depth + 1).s})`, compound: false };
      }
      case "all":
      case "any": {
        const parts = (node.args ?? []).map((x) => text(x, depth + 1));
        const word = node.op === "all" ? " and " : " or ";
        const s = parts.map((p) => (p.compound ? `(${p.s})` : p.s)).join(word);
        return { s, compound: parts.length > 1 };
      }
      default: return { s: "an unreadable condition", compound: false };
    }
  };
  return text(c, 0).s;
}

// ---------- builder helpers (the form in components/ConditionBuilder.tsx builds one level) ----------

export const always = (): Condition => ({ op: "always" });
export const fact = (f: BoolFact): Condition => ({ op: "fact", fact: f });
export const isIn = (f: SetFact, values: string[]): Condition => ({ op: "in", fact: f, values: values.map((v) => v.trim()) });
export const answerIs = (question: string, equals: boolean): Condition => ({ op: "answer", question, equals });
export const not = (arg: Condition): Condition => ({ op: "not", arg });
export const all = (...args: Condition[]): Condition => ({ op: "all", args });
export const any = (...args: Condition[]): Condition => ({ op: "any", args });

/** One row of the builder: [fact or question] [is | is not] [value]. */
export type BuilderRow =
  | { kind: "fact"; fact: BoolFact; is: boolean }
  | { kind: "in"; fact: SetFact; values: string[]; is: boolean }
  | { kind: "answer"; question: string; is: boolean };
export type BuilderMode = "always" | "all" | "any";

const rowCondition = (r: BuilderRow): Condition => {
  const base: Condition = r.kind === "fact" ? fact(r.fact) : r.kind === "in" ? isIn(r.fact, r.values) : answerIs(r.question, true);
  return r.is ? base : not(base);
};

/** Mode and rows -> condition. "always" ignores the rows; one row under all/any is just that row. */
export function buildCondition(mode: BuilderMode, rows: BuilderRow[]): Condition {
  if (mode === "always" || rows.length === 0) return always();
  const parts = rows.map(rowCondition);
  if (parts.length === 1) return parts[0];
  return mode === "all" ? { op: "all", args: parts } : { op: "any", args: parts };
}

/** Condition -> mode and rows, or null when it is deeper than the one-level builder can show. */
export function parseBuilder(c: Condition): { mode: BuilderMode; rows: BuilderRow[] } | null {
  const row = (node: Condition): BuilderRow | null => {
    let is = true;
    let n = node;
    if (n.op === "not") { is = false; n = n.arg; }
    if (n.op === "fact") return { kind: "fact", fact: n.fact, is };
    if (n.op === "in") return { kind: "in", fact: n.fact, values: [...n.values], is };
    if (n.op === "answer") return { kind: "answer", question: n.question, is: n.equals ? is : !is };
    return null;
  };
  if (c.op === "always") return { mode: "always", rows: [] };
  if (c.op === "all" || c.op === "any") {
    const rows = c.args.map(row);
    return rows.every((r) => r !== null) ? { mode: c.op, rows: rows as BuilderRow[] } : null;
  }
  const single = row(c);
  return single ? { mode: "all", rows: [single] } : null;
}
