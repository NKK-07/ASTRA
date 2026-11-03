// M2-09: the checklist merge engine (docs/plan.md 3.2): layers, overrides, ordering, conditions, requests, blockers, validators.
import { describe, expect, it } from "vitest";
import {
  applicabilityReason, doesNotApplyList, errorsOf, groupByStage, isWarning, lineSatisfied, mergeChecklist, splitByApplicability, submitBlockers,
  validateFacilityLayer, validatePlatformLayer, WARNING_PREFIX,
  type ChecklistContent, type ChecklistLine, type LayerInput, type MergedLine, type RequestInput, type Stage
} from "@/lib/core/checklist";
import { answerIs, fact, isIn, not, type ConditionFacts } from "@/lib/core/condition";

function line(key: string, over: Partial<ChecklistLine> = {}): ChecklistLine {
  return {
    key, name: `Line ${key}`, reason: `Because ${key}`, type: "file", requirement: "required", stage: "apply",
    condition: { op: "always" }, visibleToRoles: [], ...over
  };
}
const content = (lines: ChecklistLine[], extra: Partial<ChecklistContent> = {}): ChecklistContent => ({ lines, questions: [], overrides: [], ...extra });
const platform = (c: ChecklistContent, version = 1): LayerInput => ({ kind: "platform", id: "platform", label: "Platform default", version, content: c });
const owner = (c: ChecklistContent, version = 1): LayerInput => ({ kind: "owner", id: "owner:DRDO", label: "DRDO default", version, content: c });
const facility = (c: ChecklistContent, version = 1): LayerInput => ({ kind: "facility", id: "ORG-0002", label: "Proof Range A", version, content: c });
const labels = { question: (qid: string) => ({ "platform:Q-1": "Is the item sold abroad?", "ORG-0002:Q-1": "Has the item been fired before?" } as Record<string, string>)[qid] ?? qid };
const keys = (lines: MergedLine[]) => lines.map((l) => l.mergedKey);

describe("mergeChecklist: layers and source tags", () => {
  it("a platform line appears with source and label 'Platform default' and its version", () => {
    const [l] = mergeChecklist({ platform: platform(content([line("P-1", { name: "Unclassified data declaration", type: "declaration", declarationText: "This is unclassified." })]), 3), facts: {} });
    expect(l).toMatchObject({ mergedKey: "platform:P-1", source: "platform", sourceLabel: "Platform default", sourceVersion: 3, applies: true, effectiveRequirement: "required", inputs: [] });
  });

  it("tags lines from all three layers and uses published content only (the caller passes nothing else)", () => {
    const merged = mergeChecklist({ platform: platform(content([line("P-1")])), owner: owner(content([line("O-1")])), facility: facility(content([line("F-1")]), 2), facts: {} });
    expect(merged.map((m) => [m.mergedKey, m.source, m.sourceLabel, m.sourceVersion])).toEqual([
      ["platform:P-1", "platform", "Platform default", 1], ["owner:O-1", "owner", "DRDO default", 1], ["facility:F-1", "facility", "Proof Range A", 2]
    ]);
  });

  it("with no layers at all the list is empty", () => {
    expect(mergeChecklist({ facts: {} })).toEqual([]);
  });
});

describe("mergeChecklist: overrides", () => {
  const base = platform(content([line("P-1", { name: "Trial plan", requirement: "waivable" }), line("P-2", { requirement: "optional" })]));

  it("a facility override that tightens works and says who tightened it", () => {
    const fac = facility(content([], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }] }), 4);
    const merged = mergeChecklist({ platform: base, facility: fac, facts: {} });
    expect(merged[0]).toMatchObject({ mergedKey: "platform:P-1", requirement: "waivable", effectiveRequirement: "required", overriddenBy: "Tightened by Proof Range A v4" });
    expect(merged[1]).toMatchObject({ mergedKey: "platform:P-2", effectiveRequirement: "optional" });
    expect(merged[1].overriddenBy).toBeUndefined();
  });

  it("an override that would loosen is ignored by the merge (the validator refuses it at publish)", () => {
    const fac = facility(content([], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "optional" }] }));
    expect(mergeChecklist({ platform: base, facility: fac, facts: {} })[0].effectiveRequirement).toBe("waivable");
  });

  it("takes the tightest of an owner and a facility override", () => {
    const own = owner(content([], { overrides: [{ target: { layer: "platform", key: "P-2" }, requirement: "waivable" }] }));
    const fac = facility(content([], { overrides: [{ target: { layer: "platform", key: "P-2" }, requirement: "required" }] }));
    expect(mergeChecklist({ platform: base, owner: own, facility: fac, facts: {} })[1]).toMatchObject({ effectiveRequirement: "required", overriddenBy: "Tightened by Proof Range A v1" });
    const only = mergeChecklist({ platform: base, owner: own, facts: {} })[1];
    expect(only).toMatchObject({ effectiveRequirement: "waivable", overriddenBy: "Tightened by DRDO default v1" });
  });

  it("only the facility narrows who can open a line", () => {
    const fac = facility(content([], { overrides: [{ target: { layer: "platform", key: "P-1" }, visibleToRoles: ["safety_officer"] }] }));
    const own = owner(content([], { overrides: [{ target: { layer: "platform", key: "P-2" }, visibleToRoles: ["operator"] }] }));
    const merged = mergeChecklist({ platform: base, owner: own, facility: fac, facts: {} });
    expect(merged[0].visibleToRoles).toEqual(["safety_officer"]);
    expect(merged[0].overriddenBy).toBeUndefined();
    expect(merged[1].visibleToRoles).toEqual([]);
  });

  it("there is no way to drop an upper line: every upper line is in the result whatever the lower layers say", () => {
    const fac = facility(content([line("F-1")], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }, { target: { layer: "platform", key: "P-99" }, requirement: "required" }] }));
    expect(keys(mergeChecklist({ platform: base, facility: fac, facts: {} }))).toEqual(["platform:P-1", "platform:P-2", "facility:F-1"]);
  });
});

describe("mergeChecklist: ordering", () => {
  it("orders by stage, then layer, then position in the layer", () => {
    const merged = mergeChecklist({
      platform: platform(content([line("P-1", { stage: "before_trial" }), line("P-2", { stage: "apply" }), line("P-3", { stage: "apply" })])),
      owner: owner(content([line("O-1", { stage: "apply" }), line("O-2", { stage: "after_approval" })])),
      facility: facility(content([line("F-1", { stage: "after_trial" }), line("F-2", { stage: "apply" }), line("F-3", { stage: "before_trial" })])),
      facts: {}
    });
    expect(keys(merged)).toEqual([
      "platform:P-2", "platform:P-3", "owner:O-1", "facility:F-2",
      "owner:O-2",
      "platform:P-1", "facility:F-3",
      "facility:F-1"
    ]);
  });

  it("groupByStage keeps stage order and lists every stage", () => {
    const merged = mergeChecklist({ platform: platform(content([line("P-1", { stage: "after_trial" }), line("P-2")])), facts: {} });
    const g = groupByStage(merged);
    expect(Object.keys(g)).toEqual(["apply", "after_approval", "before_trial", "after_trial"]);
    expect(g.apply.map((l) => l.key)).toEqual(["P-2"]);
    expect(g.after_trial.map((l) => l.key)).toEqual(["P-1"]);
    expect(g.after_approval).toEqual([]);
  });
});

describe("mergeChecklist: conditions hide lines", () => {
  const plat = platform(content([
    line("P-1", { name: "Always" }),
    line("P-2", { name: "Safety data sheet", condition: fact("energetic_item") }),
    line("P-3", { name: "Sanction letter", condition: fact("funded_scheme") })
  ]));
  const apply = (facts: ConditionFacts) => mergeChecklist({ platform: plat, facts }).map((l) => l.applies);

  it("applies is true, false or unknown from the facts", () => {
    expect(apply({ energeticItem: false, fundedScheme: true })).toEqual([true, false, true]);
    expect(apply({ energeticItem: true, fundedScheme: false })).toEqual([true, true, false]);
    expect(apply({})).toEqual([true, "unknown", "unknown"]);
  });

  it("carries the inputs the condition depends on", () => {
    const merged = mergeChecklist({ platform: platform(content([line("P-1", { condition: { op: "all", args: [fact("energetic_item"), answerIs("platform:Q-1", true)] } })])), facts: {} });
    expect(merged[0].inputs).toEqual([{ kind: "fact", fact: "energetic_item" }, { kind: "question", qid: "platform:Q-1" }]);
  });

  it("splits needed, pending and does-not-apply, with a reason for each line that does not apply", () => {
    const facts: ConditionFacts = { energeticItem: false };
    const merged = mergeChecklist({ platform: plat, facts });
    const s = splitByApplicability(merged);
    expect(s.needed.map((l) => l.key)).toEqual(["P-1"]);
    expect(s.pending.map((l) => l.key)).toEqual(["P-3"]);
    expect(s.doesNotApply.map((l) => l.key)).toEqual(["P-2"]);
    expect(doesNotApplyList(merged, facts, labels)).toEqual([
      { line: merged[1], reason: "Applies only if the item is energetic. You said the item is not energetic." }
    ]);
  });

  it("explains why each line is on the list", () => {
    const merged = mergeChecklist({
      platform: platform(content([
        line("P-1"), line("P-2", { condition: fact("energetic_item") }), line("P-3", { condition: answerIs("platform:Q-1", true) }),
        line("P-4", { condition: isIn("scheme", ["idex"]) })
      ], { questions: [{ key: "Q-1", text: "Is the item sold abroad?" }] })),
      facts: { energeticItem: true, answers: { "platform:Q-1": false } }
    });
    const why = merged.map((l) => applicabilityReason(l, { energeticItem: true, answers: { "platform:Q-1": false } }, labels));
    expect(why).toEqual([
      "Needed for every application.",
      "Applies because the item is energetic.",
      "Applies only if “Is the item sold abroad?” is yes. You answered No to “Is the item sold abroad?”.",
      "Applies only if scheme is idex. Answer the question to find out."
    ]);
  });
});

describe("mergeChecklist: requests become lines", () => {
  const req = (id: string, over: Partial<RequestInput> = {}): RequestInput => ({
    id, what: `Document ${id}`, why: "We need it", responseType: "file", required: true, raisedByLabel: "Safety officer", visibleToRoles: [], ...over
  });

  it("a request is a line with source request, the earliest open stage and always applies", () => {
    const merged = mergeChecklist({
      platform: platform(content([line("P-1"), line("P-2", { stage: "before_trial" })])),
      requests: [req("REQ-0001"), req("REQ-0002", { required: false, responseType: "text", visibleToRoles: ["safety_officer"] })],
      facts: {}
    });
    expect(keys(merged)).toEqual(["platform:P-1", "request:REQ-0001", "request:REQ-0002", "platform:P-2"]);
    expect(merged[1]).toMatchObject({
      source: "request", sourceLabel: "Request from Safety officer", sourceVersion: 0, stage: "apply", type: "file", name: "Document REQ-0001",
      reason: "We need it", effectiveRequirement: "required", applies: true, inputs: []
    });
    expect(merged[2]).toMatchObject({ type: "text", effectiveRequirement: "optional", visibleToRoles: ["safety_officer"] });
  });

  it("lands on the earliest stage that is open", () => {
    const merged = mergeChecklist({ requests: [req("REQ-0001")], openedStages: ["before_trial", "after_approval"], facts: {} });
    expect(merged[0].stage).toBe("after_approval");
  });

  it("is not counted by submitBlockers (a request is answered through its thread)", () => {
    const merged = mergeChecklist({ requests: [req("REQ-0001")], facts: {} });
    expect(submitBlockers(merged, {}, ["apply"])).toEqual([]);
  });
});

describe("lineSatisfied", () => {
  const f = { type: "file" as const }, t = { type: "text" as const }, d = { type: "declaration" as const }, p = { type: "payment" as const };
  const file = { sha256: "x" };
  it("file and payment need at least one file", () => {
    expect(lineSatisfied(f, undefined)).toBe("missing");
    expect(lineSatisfied(f, { files: [] })).toBe("missing");
    expect(lineSatisfied(f, { files: [file] })).toBe("satisfied");
    expect(lineSatisfied(p, { files: [file] })).toBe("satisfied");
    expect(lineSatisfied(p, { files: [] })).toBe("missing");
  });
  it("text needs non-empty trimmed text", () => {
    expect(lineSatisfied(t, { text: "   " })).toBe("missing");
    expect(lineSatisfied(t, { text: " yes " })).toBe("satisfied");
  });
  it("a declaration needs the accepted declaration", () => {
    expect(lineSatisfied(d, {})).toBe("missing");
    expect(lineSatisfied(d, { declaration: { by: "x" } })).toBe("satisfied");
  });
  it("a skip request waits, is waived when accepted, and falls back to the content when refused", () => {
    expect(lineSatisfied(f, { waiver: {} })).toBe("waiver_pending");
    expect(lineSatisfied(f, { waiver: { decision: { accepted: true } } })).toBe("waived");
    expect(lineSatisfied(f, { waiver: { decision: { accepted: false } } })).toBe("missing");
    expect(lineSatisfied(f, { files: [file], waiver: { decision: { accepted: false } } })).toBe("satisfied");
  });
});

describe("submitBlockers", () => {
  const ALL_STAGES: Stage[] = ["apply", "after_approval", "before_trial", "after_trial"];
  const merged = (lines: ChecklistLine[], facts: ConditionFacts = {}) => mergeChecklist({ platform: platform(content(lines)), facts });

  it("a required line blocks until it is satisfied", () => {
    const lines = merged([line("P-1")]);
    expect(submitBlockers(lines, {}, ["apply"])).toEqual([{ mergedKey: "platform:P-1", reason: "Required" }]);
    expect(submitBlockers(lines, { "platform:P-1": { files: [{}] } }, ["apply"])).toEqual([]);
  });

  it("a required line with a pending skip request still blocks; an accepted skip clears it", () => {
    const lines = merged([line("P-1")]);
    expect(submitBlockers(lines, { "platform:P-1": { waiver: {} } }, ["apply"])).toHaveLength(1);
    expect(submitBlockers(lines, { "platform:P-1": { waiver: { decision: { accepted: true } } } }, ["apply"])).toEqual([]);
  });

  it("a waivable line blocks until provided or a skip is requested", () => {
    const lines = merged([line("P-1", { requirement: "waivable" })]);
    expect(submitBlockers(lines, {}, ["apply"])).toEqual([{ mergedKey: "platform:P-1", reason: "Provide it or request a waiver with a reason" }]);
    expect(submitBlockers(lines, { "platform:P-1": { waiver: {} } }, ["apply"])).toEqual([]);
    expect(submitBlockers(lines, { "platform:P-1": { waiver: { decision: { accepted: false } } } }, ["apply"])).toHaveLength(1);
  });

  it("an optional line never blocks", () => {
    expect(submitBlockers(merged([line("P-1", { requirement: "optional" })]), {}, ["apply"])).toEqual([]);
  });

  it("lines at later stages never block a submit, but do once their stage is open", () => {
    const lines = merged([line("P-1", { stage: "before_trial" }), line("P-2", { stage: "after_trial" })]);
    expect(submitBlockers(lines, {}, ["apply"])).toEqual([]);
    expect(submitBlockers(lines, {}, ["apply", "before_trial"]).map((b) => b.mergedKey)).toEqual(["platform:P-1"]);
    expect(submitBlockers(lines, {}, ALL_STAGES)).toHaveLength(2);
  });

  it("a line that does not apply never blocks", () => {
    expect(submitBlockers(merged([line("P-1", { condition: fact("energetic_item") })], { energeticItem: false }), {}, ["apply"])).toEqual([]);
  });

  it("an unanswered input blocks and names the exact input: the energetic yes/no", () => {
    const lines = merged([line("P-1", { condition: fact("energetic_item"), requirement: "optional" })]);
    expect(submitBlockers(lines, {}, ["apply"])).toEqual([
      { mergedKey: "platform:P-1", reason: "Answer: Does the item contain energetic material?", input: { kind: "fact", fact: "energetic_item" } }
    ]);
  });

  it("an unanswered question blocks with the question's text, even for an optional line", () => {
    const lines = merged([line("P-1", { condition: answerIs("platform:Q-1", true), requirement: "optional" })]);
    expect(submitBlockers(lines, {}, ["apply"], { labels })).toEqual([
      { mergedKey: "platform:P-1", reason: "Answer: Is the item sold abroad?", input: { kind: "question", qid: "platform:Q-1" } }
    ]);
  });

  it("with the facts given, names the input that is still missing, not one already answered", () => {
    const facts: ConditionFacts = { energeticItem: true };
    const lines = merged([line("P-1", { condition: { op: "all", args: [fact("energetic_item"), answerIs("platform:Q-1", true)] } })], facts);
    expect(submitBlockers(lines, {}, ["apply"], { facts, labels })[0]).toMatchObject({ reason: "Answer: Is the item sold abroad?", input: { kind: "question", qid: "platform:Q-1" } });
  });

  it("the answer unblocks, then the line itself blocks if it applies and is required", () => {
    const facts: ConditionFacts = { energeticItem: true };
    const lines = merged([line("P-1", { condition: not(not(fact("energetic_item"))) })], facts);
    expect(submitBlockers(lines, {}, ["apply"])).toEqual([{ mergedKey: "platform:P-1", reason: "Required" }]);
  });
});

describe("validatePlatformLayer", () => {
  const good = (): ChecklistContent => content([line("P-1", { type: "declaration", declarationText: "I declare." })], { questions: [{ key: "Q-1", text: "Is it?" }] });

  it("accepts a good layer", () => {
    expect(validatePlatformLayer(good())).toEqual([]);
  });

  it("refuses a line without a name, a reason, a declaration text, a known type, a stage or a valid condition", () => {
    const c = content([
      line("P-1", { name: "  " }), line("P-2", { reason: "" }), line("P-3", { type: "declaration" }), line("P-4", { type: "image" as never }),
      line("P-5", { stage: "never" as never }), line("P-6", { condition: { op: "bogus" } as never }), line("P-7", { condition: answerIs("platform:Q-9", true) }),
      line("P-8", { requirement: "sometimes" as never })
    ]);
    const m = validatePlatformLayer(c).join(" | ");
    expect(m).toMatch(/Line P-1: the name/);
    expect(m).toMatch(/Line P-2: the reason/);
    expect(m).toMatch(/Line P-3: a declaration needs its text/);
    expect(m).toMatch(/Line P-4: unknown type/);
    expect(m).toMatch(/Line P-5: unknown stage/);
    expect(m).toMatch(/Line P-6: Unknown condition "bogus"/);
    expect(m).toMatch(/Line P-7: .*question that does not exist/);
    expect(m).toMatch(/Line P-8: unknown requirement/);
  });

  it("accepts a condition that refers to a question of its own layer, including a retired one", () => {
    const c = content([line("P-1", { condition: answerIs("platform:Q-1", true) })], { questions: [{ key: "Q-1", text: "Is it?", retired: true }] });
    expect(validatePlatformLayer(c)).toEqual([]);
  });

  it("refuses duplicate keys and overrides", () => {
    expect(validatePlatformLayer(content([line("P-1"), line("P-1")])).join(" ")).toMatch(/Line P-1 appears more than once/);
    expect(validatePlatformLayer(content([line("P-1")], { overrides: [{ target: { layer: "platform", key: "P-1" }, requirement: "required" }] })).join(" ")).toMatch(/cannot override/);
  });

  it("does not throw on garbage", () => {
    expect(() => validatePlatformLayer(null as never)).not.toThrow();
    expect(validatePlatformLayer({ lines: "x" } as never).length).toBeGreaterThan(0);
  });
});

describe("validateFacilityLayer", () => {
  const upper = {
    platform: content([line("P-1", { name: "Unclassified data declaration", requirement: "required" }), line("P-2", { name: "Trial plan", requirement: "waivable" })], { questions: [{ key: "Q-1", text: "Sold abroad?" }] }),
    owner: content([line("O-1", { name: "Owner form", requirement: "required" })])
  };
  const ov = (layer: "platform" | "owner", key: string, requirement: "optional" | "waivable" | "required") => ({ target: { layer, key }, requirement });

  it("refuses making a required platform line optional, with the plan's message", () => {
    const m = validateFacilityLayer(content([], { overrides: [ov("platform", "P-1", "optional")] }), upper);
    expect(m).toEqual(["‘Unclassified data declaration’ is a platform default and cannot be made optional"]);
  });

  it("refuses relaxing required to waivable, and waivable to optional, and names the owner layer", () => {
    expect(validateFacilityLayer(content([], { overrides: [ov("platform", "P-1", "waivable")] }), upper)[0]).toMatch(/cannot be relaxed to “required unless you agree to skip it”/);
    expect(validateFacilityLayer(content([], { overrides: [ov("platform", "P-2", "optional")] }), upper)[0]).toMatch(/‘Trial plan’ is a platform default and cannot be made optional/);
    expect(validateFacilityLayer(content([], { overrides: [ov("owner", "O-1", "optional")] }), upper)[0]).toMatch(/‘Owner form’ is an? owner default and cannot be made optional/);
  });

  it("accepts tightening and equal requirements", () => {
    expect(validateFacilityLayer(content([], { overrides: [ov("platform", "P-2", "required"), ov("platform", "P-1", "required"), ov("owner", "O-1", "required")] }), upper)).toEqual([]);
  });

  it("lists an override whose target no longer exists as a warning, not an error", () => {
    const m = validateFacilityLayer(content([], { overrides: [ov("platform", "P-9", "required")] }), upper);
    expect(m).toHaveLength(1);
    expect(isWarning(m[0])).toBe(true);
    expect(m[0].startsWith(WARNING_PREFIX)).toBe(true);
    expect(errorsOf(m)).toEqual([]);
  });

  it("checks the facility's own lines and conditions, including questions of the layers above when ids are given", () => {
    const ids = { self: "ORG-0002" };
    const good = content([line("F-1", { condition: answerIs("platform:Q-1", true) }), line("F-2", { condition: answerIs("ORG-0002:Q-1", true) })], { questions: [{ key: "Q-1", text: "Fired before?" }] });
    expect(validateFacilityLayer(good, upper, ids)).toEqual([]);
    const bad = content([line("F-1", { condition: answerIs("platform:Q-5", true) })]);
    expect(validateFacilityLayer(bad, upper, ids).join(" ")).toMatch(/question that does not exist/);
    expect(validateFacilityLayer(content([line("F-1", { name: "" })]), upper, ids).join(" ")).toMatch(/Line F-1: the name/);
  });

  it("without ids it still checks everything but whether a question exists", () => {
    expect(validateFacilityLayer(content([line("F-1", { condition: answerIs("ORG-0002:Q-1", true) })]), upper)).toEqual([]);
    expect(validateFacilityLayer(content([line("F-1", { condition: { op: "bogus" } as never })]), upper).join(" ")).toMatch(/Unknown condition/);
  });

  it("refuses an override that points at neither the platform nor the owner layer", () => {
    expect(validateFacilityLayer(content([], { overrides: [{ target: { layer: "facility" as never, key: "F-1" }, requirement: "required" }] }), upper).join(" ")).toMatch(/platform or owner line/);
  });
});
