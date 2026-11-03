// M2-11: what the editor components are built on. ConditionBuilder produces conditions with buildCondition and reads them
// back with parseBuilder (lib/core/condition.ts); ChecklistEditor shows lineSentence under each line; publishing shows
// summariseChange. The components themselves are exercised in the browser; the logic they rely on is checked here.
import { describe, expect, it } from "vitest";
import { lineSentence, stricterThan, summariseChange, type ChecklistContent, type ChecklistLine } from "@/lib/core/checklist";
import {
  buildCondition, describeCondition, parseBuilder, validateCondition,
  type BuilderMode, type BuilderRow, type Condition, type DescribeLabels
} from "@/lib/core/condition";

const labels: DescribeLabels = { question: (q) => ({ "F:Q-1": "Has the item been fired before?" } as Record<string, string>)[q] ?? q };
const known = new Set(["F:Q-1", "platform:Q-1"]);

const ROWS: BuilderRow[] = [
  { kind: "fact", fact: "funded_scheme", is: true },
  { kind: "fact", fact: "energetic_item", is: false },
  { kind: "fact", fact: "first_time_here", is: true },
  { kind: "in", fact: "test_family", values: ["rocket", "fuze"], is: true },
  { kind: "in", fact: "scheme", values: ["idex"], is: false },
  { kind: "in", fact: "firm_type", values: ["startup", "msme"], is: true },
  { kind: "in", fact: "product_category", values: ["UAS"], is: true },
  { kind: "answer", question: "F:Q-1", is: true },
  { kind: "answer", question: "platform:Q-1", is: false }
];

describe("ConditionBuilder round trip: every row the form can make survives build, validate and parse", () => {
  it("each single row", () => {
    for (const row of ROWS) {
      const c = buildCondition("all", [row]);
      expect(validateCondition(c, { knownQuestions: known }), JSON.stringify(row)).toEqual([]);
      expect(parseBuilder(c)).toEqual({ mode: "all", rows: [row] });
    }
  });

  it("every pair of rows under all and under any, and the long case at the row limit", () => {
    const modes: BuilderMode[] = ["all", "any"];
    for (const mode of modes) {
      for (const a of ROWS) {
        for (const b of ROWS) {
          const c = buildCondition(mode, [a, b]);
          expect(validateCondition(c, { knownQuestions: known })).toEqual([]);
          expect(parseBuilder(c)).toEqual({ mode, rows: [a, b] });
        }
      }
      const six = ROWS.slice(0, 6);
      const c = buildCondition(mode, six);
      expect(validateCondition(c, { knownQuestions: known })).toEqual([]);
      expect(parseBuilder(c)).toEqual({ mode, rows: six });
    }
  });

  it("“Always” is the empty form and rows are ignored under it", () => {
    expect(buildCondition("always", ROWS)).toEqual({ op: "always" });
    expect(parseBuilder({ op: "always" })).toEqual({ mode: "always", rows: [] });
    expect(buildCondition("all", [])).toEqual({ op: "always" });
  });

  it("a row with no values builds a condition the checks refuse, so the form cannot save it", () => {
    const c = buildCondition("all", [{ kind: "in", fact: "test_family", values: [], is: true }]);
    expect(validateCondition(c, { knownQuestions: known })).toEqual(["An “is one of” condition needs 1 to 20 values."]);
  });

  it("a condition deeper than one level is not forced into the form; the form says so", () => {
    const deep: Condition = { op: "all", args: [{ op: "any", args: [{ op: "fact", fact: "funded_scheme" }, { op: "fact", fact: "energetic_item" }] }, { op: "fact", fact: "first_time_here" }] };
    expect(parseBuilder(deep)).toBeNull();
    expect(describeCondition(deep, labels)).toBe("(the application is under a funded scheme or the item is energetic) and it is the firm’s first trial at this facility");
  });

  it("the sentence the builder shows under the rules", () => {
    expect(describeCondition(buildCondition("all", [ROWS[3], ROWS[7]]), labels)).toBe("test family is rocket or fuze and “Has the item been fired before?” is yes");
    expect(describeCondition(buildCondition("any", [ROWS[1], ROWS[4]]), labels)).toBe("the item is not energetic or scheme is not idex");
    expect(describeCondition(buildCondition("always", []), labels)).toBe("Always");
  });
});

describe("lineSentence: the preview under each line in the editor", () => {
  const line = (over: Partial<Pick<ChecklistLine, "type" | "name" | "requirement" | "stage" | "condition">>) =>
    ({ type: "file" as const, name: "Sanction letter", requirement: "required" as const, stage: "apply" as const, condition: { op: "always" } as Condition, ...over });

  it("reads like the plan's example", () => {
    expect(lineSentence(line({ condition: { op: "fact", fact: "funded_scheme" } }), labels)).toBe("Firms using a funded scheme must upload Sanction letter when they apply.");
  });

  it("covers every type, requirement and stage", () => {
    expect(lineSentence(line({ type: "text", name: "Test plan" }), labels)).toBe("Firms must write an answer for Test plan when they apply.");
    expect(lineSentence(line({ type: "declaration", name: "Unclassified data", stage: "after_approval" }), labels)).toBe("Firms must accept the declaration Unclassified data after the application is approved.");
    expect(lineSentence(line({ type: "payment", name: "Test fee", stage: "before_trial", requirement: "optional" }), labels)).toBe("Firms may upload proof of payment for Test fee before the trial.");
    expect(lineSentence(line({ name: "Report", stage: "after_trial", requirement: "waivable" }), labels)).toBe("Firms must upload Report (or ask the facility to skip it) after the trial.");
  });

  it("names the condition when it has no short form", () => {
    expect(lineSentence(line({ name: "MSDS", stage: "before_trial", condition: { op: "fact", fact: "energetic_item" } }), labels)).toBe("Firms with an energetic item must upload MSDS before the trial.");
    expect(lineSentence(line({ condition: { op: "in", fact: "test_family", values: ["rocket"] } }), labels)).toBe("If test family is rocket, firms must upload Sanction letter when they apply.");
    expect(lineSentence(line({ condition: { op: "answer", question: "F:Q-1", equals: true } }), labels)).toBe("If “Has the item been fired before?” is yes, firms must upload Sanction letter when they apply.");
  });
});

describe("stricterThan and summariseChange", () => {
  it("lists only the stricter requirements, loosest first", () => {
    expect(stricterThan("optional")).toEqual(["waivable", "required"]);
    expect(stricterThan("waivable")).toEqual(["required"]);
    expect(stricterThan("required")).toEqual([]);
  });

  const L = (key: string, over: Partial<ChecklistLine> = {}): ChecklistLine => ({
    key, name: `Line ${key}`, reason: "r", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [], ...over
  });
  const C = (lines: ChecklistLine[], extra: Partial<ChecklistContent> = {}): ChecklistContent => ({ lines, questions: [], overrides: [], ...extra });

  it("counts added, changed and removed lines and names them", () => {
    const prev = C([L("F-1"), L("F-2"), L("F-3")]);
    const next = C([L("F-1"), L("F-2", { reason: "new reason" }), L("F-4")]);
    expect(summariseChange(prev, next)).toMatchObject({ added: 1, changed: 1, removed: 1, names: { added: ["Line F-4"], changed: ["Line F-2"], removed: ["Line F-3"] }, identical: false });
  });

  it("everything about a line counts: condition, stage, roles; but a template re-stamped with the same file does not", () => {
    const base = C([L("F-1")]);
    for (const over of [{ condition: { op: "fact", fact: "energetic_item" } as Condition }, { stage: "after_trial" as const }, { visibleToRoles: ["operator" as const] }, { requirement: "optional" as const }, { name: "Renamed" }]) {
      expect(summariseChange(base, C([L("F-1", over)])).changed, JSON.stringify(over)).toBe(1);
    }
    const file = { sha256: "a".repeat(64), name: "f.pdf", size: 3, mime: "application/pdf" };
    const a = C([L("F-1", { templateFile: { ...file, declaredUnclassified: { accountId: "ACC-0001", at: "2026-11-03T05:00:00.000Z" } } })]);
    const b = C([L("F-1", { templateFile: { ...file, declaredUnclassified: { accountId: "ACC-0002", at: "2026-11-09T05:00:00.000Z" } } })]);
    expect(summariseChange(a, b)).toMatchObject({ changed: 0, identical: true });
  });

  it("sees changes to questions, overrides and order even when no line changed", () => {
    const base = C([L("F-1"), L("F-2")], { questions: [{ key: "Q-1", text: "A?" }] });
    expect(summariseChange(base, C([L("F-1"), L("F-2")], { questions: [{ key: "Q-1", text: "A?" }, { key: "Q-2", text: "B?" }] }))).toMatchObject({ questionsAdded: 1, identical: false });
    expect(summariseChange(base, C([L("F-1"), L("F-2")], { questions: [{ key: "Q-1", text: "A?", retired: true }] }))).toMatchObject({ questionsChanged: 1, identical: false });
    expect(summariseChange(base, C([L("F-1"), L("F-2")], { questions: base.questions, overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }] }))).toMatchObject({ overridesChanged: 1, identical: false });
    expect(summariseChange(base, C([L("F-2"), L("F-1")], { questions: base.questions }))).toMatchObject({ added: 0, changed: 0, removed: 0, identical: false });
    expect(summariseChange(base, C([L("F-1"), L("F-2")], { questions: base.questions })).identical).toBe(true);
  });

  it("before the first version nothing is ever 'identical'", () => {
    expect(summariseChange(null, C([]))).toMatchObject({ added: 0, identical: false });
    expect(summariseChange(null, C([L("F-1")]))).toMatchObject({ added: 1 });
  });
});
