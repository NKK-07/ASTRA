// M2-08: the condition language (docs/plan.md 3.1): three-valued evaluation, validation, English, inputs, builder helpers.
import { describe, expect, it } from "vitest";
import {
  all, always, answerIs, any, buildCondition, describeCondition, evaluateCondition, fact, inputKnown, inputsIn, isIn, not,
  parseBuilder, validateCondition, type BuilderRow, type Condition, type ConditionFacts, type Tri
} from "@/lib/core/condition";
import { looseKey, norm, tidy } from "@/lib/core/norm";

const known = new Set(["platform:Q-1", "fac-1:Q-1"]);
const labels = { question: (qid: string) => (qid === "platform:Q-1" ? "Is the item sold abroad?" : qid) };
const T = fact("energetic_item");

describe("evaluateCondition: each op is true, false and unknown", () => {
  it("always is true for any facts", () => {
    expect(evaluateCondition(always(), {})).toBe(true);
  });

  it("fact reads the matching boolean, and is unknown when it was not given", () => {
    const cases: [Condition, keyof ConditionFacts][] = [
      [fact("funded_scheme"), "fundedScheme"], [fact("energetic_item"), "energeticItem"], [fact("first_time_here"), "firstTimeHere"]
    ];
    for (const [c, key] of cases) {
      expect(evaluateCondition(c, { [key]: true })).toBe(true);
      expect(evaluateCondition(c, { [key]: false })).toBe(false);
      expect(evaluateCondition(c, {})).toBe("unknown");
    }
  });

  it("in: set facts match any value, false when set but absent, unknown when not given", () => {
    expect(evaluateCondition(isIn("scheme", ["idex", "tdf"]), { scheme: "tdf" })).toBe(true);
    expect(evaluateCondition(isIn("scheme", ["idex", "tdf"]), { scheme: "own" })).toBe(false);
    expect(evaluateCondition(isIn("scheme", ["idex"]), {})).toBe("unknown");
    expect(evaluateCondition(isIn("firm_type", ["startup"]), { firmType: "startup" })).toBe(true);
    expect(evaluateCondition(isIn("firm_type", ["startup"]), { firmType: "msme" })).toBe(false);
    expect(evaluateCondition(isIn("firm_type", ["startup"]), {})).toBe("unknown");
    expect(evaluateCondition(isIn("product_category", ["fuze"]), { productCategory: "Fuze" })).toBe(true);
    expect(evaluateCondition(isIn("product_category", ["fuze"]), {})).toBe("unknown");
  });

  it("normalises before comparing: case and spacing do not matter", () => {
    expect(evaluateCondition(isIn("test_family", ["Rocket "]), { testFamilies: ["rocket"] })).toBe(true);
    expect(evaluateCondition(isIn("test_family", ["rocket"]), { testFamilies: [" ROCKET  "] })).toBe(true);
    expect(evaluateCondition(isIn("test_family", ["rocket motor"]), { testFamilies: ["Rocket   Motor"] })).toBe(true);
  });

  it("test_family intersects the set of chosen tests' families with the values", () => {
    const c = isIn("test_family", ["rocket", "fuze"]);
    expect(evaluateCondition(c, { testFamilies: ["emc", "fuze"] })).toBe(true);
    expect(evaluateCondition(c, { testFamilies: ["emc", "flight"] })).toBe(false);
    expect(evaluateCondition(c, { testFamilies: [] })).toBe(false);
    expect(evaluateCondition(c, {})).toBe("unknown");
  });

  it("answer compares the stored yes/no with `equals`, and is unknown when unanswered", () => {
    const c = answerIs("platform:Q-1", true);
    expect(evaluateCondition(c, { answers: { "platform:Q-1": true } })).toBe(true);
    expect(evaluateCondition(c, { answers: { "platform:Q-1": false } })).toBe(false);
    expect(evaluateCondition(answerIs("platform:Q-1", false), { answers: { "platform:Q-1": false } })).toBe(true);
    expect(evaluateCondition(c, { answers: {} })).toBe("unknown");
    expect(evaluateCondition(c, {})).toBe("unknown");
  });
});

describe("Kleene tables for not, all and any", () => {
  const vals: Tri[] = [true, false, "unknown"];
  // a leaf whose value we choose: the energetic fact (true/false/undefined)
  const leaf = (v: Tri): [Condition, ConditionFacts] => [T, v === "unknown" ? {} : { energeticItem: v }];
  const lone = (v: Tri) => evaluateCondition(...leaf(v));

  it("leaf helper yields each value", () => {
    expect(vals.map(lone)).toEqual([true, false, "unknown"]);
  });

  it("not: true<->false, unknown stays", () => {
    const [c, f] = [not(T), (v: Tri): ConditionFacts => (v === "unknown" ? {} : { energeticItem: v })];
    expect(evaluateCondition(c, f(true))).toBe(false);
    expect(evaluateCondition(c, f(false))).toBe(true);
    expect(evaluateCondition(c, f("unknown"))).toBe("unknown");
  });

  it("all and any over every pair of values", () => {
    const A = fact("energetic_item"), B = fact("funded_scheme");
    const facts = (a: Tri, b: Tri): ConditionFacts => ({
      ...(a === "unknown" ? {} : { energeticItem: a }), ...(b === "unknown" ? {} : { fundedScheme: b })
    });
    const andT: Record<string, Tri> = {
      "true,true": true, "true,false": false, "true,unknown": "unknown",
      "false,true": false, "false,false": false, "false,unknown": false,
      "unknown,true": "unknown", "unknown,false": false, "unknown,unknown": "unknown"
    };
    const orT: Record<string, Tri> = {
      "true,true": true, "true,false": true, "true,unknown": true,
      "false,true": true, "false,false": false, "false,unknown": "unknown",
      "unknown,true": true, "unknown,false": "unknown", "unknown,unknown": "unknown"
    };
    for (const a of vals) for (const b of vals) {
      const key = `${a},${b}`;
      expect(evaluateCondition(all(A, B), facts(a, b)), `all ${key}`).toBe(andT[key]);
      expect(evaluateCondition(any(A, B), facts(a, b)), `any ${key}`).toBe(orT[key]);
    }
  });

  it("a false argument settles all, and a true argument settles any, whatever else is unknown", () => {
    expect(evaluateCondition(all(T, fact("funded_scheme")), { fundedScheme: false })).toBe(false);
    expect(evaluateCondition(any(T, fact("funded_scheme")), { fundedScheme: true })).toBe(true);
  });

  it("never throws and answers unknown for data that is not a condition", () => {
    expect(evaluateCondition({ op: "bogus" } as never, {})).toBe("unknown");
    expect(evaluateCondition(null as never, {})).toBe("unknown");
    expect(evaluateCondition({ op: "all", args: "x" } as never, {})).toBe("unknown");
    let deep: Condition = always();
    for (let i = 0; i < 5000; i++) deep = not(deep);
    expect(() => evaluateCondition(deep, {})).not.toThrow();
  });
});

describe("validateCondition", () => {
  const ok = (c: unknown) => validateCondition(c, { knownQuestions: known });

  it("accepts every op", () => {
    for (const c of [
      always(), fact("energetic_item"), isIn("scheme", ["idex"]), answerIs("platform:Q-1", true), answerIs("fac-1:Q-1", false),
      not(fact("funded_scheme")), all(fact("energetic_item"), isIn("test_family", ["rocket"])), any(always(), not(always()))
    ]) expect(ok(c), JSON.stringify(c)).toEqual([]);
  });

  it("ignores extra properties", () => {
    expect(ok({ op: "always", note: "x" })).toEqual([]);
  });

  it("rejects an unknown op and an unknown fact", () => {
    expect(ok({ op: "bogus" }).join(" ")).toMatch(/Unknown condition "bogus"/);
    expect(ok({ op: "fact", fact: "moon_phase" }).join(" ")).toMatch(/Unknown fact "moon_phase"/);
    expect(ok({ op: "in", fact: "energetic_item", values: ["x"] }).join(" ")).toMatch(/Unknown fact/);
    expect(ok(null).length).toBeGreaterThan(0);
    expect(ok("always").length).toBeGreaterThan(0);
    expect(ok([]).length).toBeGreaterThan(0);
  });

  it("allows depth 4 and rejects depth 5", () => {
    const d = (n: number): Condition => (n <= 1 ? always() : not(d(n - 1)));
    expect(ok(d(4))).toEqual([]);
    expect(ok(d(5)).join(" ")).toMatch(/at most 4 levels/);
  });

  it("allows 25 nodes and rejects 26", () => {
    const wide = (n: number): Condition => all(...Array.from({ length: n }, () => always()));
    // all(...) is one node plus its arguments: 24 + 1 = 25
    expect(ok({ op: "all", args: [wide(9), wide(9), ...Array.from({ length: 4 }, () => always())] })).toEqual([]);
    const nodes25 = { op: "all", args: [wide(9), wide(9), ...Array.from({ length: 5 }, () => always())] }; // 1 + 10 + 10 + 5 = 26
    expect(ok(nodes25).join(" ")).toMatch(/at most 25 parts/);
  });

  it("rejects an `in` with no values, too many, or a bad value", () => {
    expect(ok({ op: "in", fact: "scheme", values: [] }).join(" ")).toMatch(/needs 1 to 20 values/);
    expect(ok({ op: "in", fact: "scheme", values: Array.from({ length: 21 }, (_, i) => `v${i}`) }).join(" ")).toMatch(/needs 1 to 20 values/);
    expect(ok({ op: "in", fact: "scheme", values: Array.from({ length: 20 }, (_, i) => `v${i}`) })).toEqual([]);
    expect(ok({ op: "in", fact: "scheme", values: ["   "] }).join(" ")).toMatch(/1 to 80 characters/);
    expect(ok({ op: "in", fact: "scheme", values: ["x".repeat(81)] }).join(" ")).toMatch(/1 to 80 characters/);
    expect(ok({ op: "in", fact: "scheme", values: ["x".repeat(80)] })).toEqual([]);
    expect(ok({ op: "in", fact: "scheme", values: [3] }).join(" ")).toMatch(/1 to 80 characters/);
  });

  it("rejects all/any with no arguments or more than ten", () => {
    expect(ok({ op: "all", args: [] }).join(" ")).toMatch(/needs 1 to 10 parts/);
    expect(ok({ op: "any", args: Array.from({ length: 11 }, () => always()) }).join(" ")).toMatch(/needs 1 to 10 parts/);
    expect(ok({ op: "any", args: Array.from({ length: 10 }, () => always()) })).toEqual([]);
    expect(ok({ op: "all" }).length).toBeGreaterThan(0);
  });

  it("rejects an answer to a question that is not known, and one without yes/no", () => {
    expect(ok(answerIs("platform:Q-9", true)).join(" ")).toMatch(/question that does not exist/);
    expect(ok({ op: "answer", question: "platform:Q-1" }).join(" ")).toMatch(/yes or no/);
  });

  it("never throws on hostile input, including a cycle", () => {
    const cyc: Record<string, unknown> = { op: "not" };
    cyc.arg = cyc;
    expect(() => ok(cyc)).not.toThrow();
    expect(ok(cyc).length).toBeGreaterThan(0);
    expect(() => ok(JSON.parse('{"op":"all","args":[{"op":"not"}]}'))).not.toThrow();
  });
});

describe("describeCondition", () => {
  const d = (c: Condition) => describeCondition(c, labels);

  it("describes each op in English", () => {
    expect(d(always())).toBe("Always");
    expect(d(fact("energetic_item"))).toBe("the item is energetic");
    expect(d(not(fact("energetic_item")))).toBe("the item is not energetic");
    expect(d(fact("funded_scheme"))).toBe("the application is under a funded scheme");
    expect(d(fact("first_time_here"))).toBe("it is the firm’s first trial at this facility");
    expect(d(isIn("test_family", ["rocket", "fuze"]))).toBe("test family is rocket or fuze");
    expect(d(isIn("scheme", ["idex"]))).toBe("scheme is idex");
    expect(d(isIn("test_family", ["a", "b", "c"]))).toBe("test family is a, b or c");
    expect(d(not(isIn("test_family", ["rocket", "fuze"])))).toBe("test family is neither rocket nor fuze");
    expect(d(not(isIn("test_family", ["rocket"])))).toBe("test family is not rocket");
    expect(d(answerIs("platform:Q-1", true))).toBe("“Is the item sold abroad?” is yes");
    expect(d(answerIs("platform:Q-1", false))).toBe("“Is the item sold abroad?” is no");
    expect(d(not(answerIs("platform:Q-1", true)))).toBe("“Is the item sold abroad?” is no");
  });

  it("joins with and / or and puts nested groups in parentheses", () => {
    expect(d(all(fact("energetic_item"), fact("funded_scheme")))).toBe("the item is energetic and the application is under a funded scheme");
    expect(d(any(fact("energetic_item"), isIn("scheme", ["idex"])))).toBe("the item is energetic or scheme is idex");
    expect(d(all(fact("energetic_item"), any(fact("funded_scheme"), isIn("scheme", ["tdf"])))))
      .toBe("the item is energetic and (the application is under a funded scheme or scheme is tdf)");
  });

  it("uses a value label when given", () => {
    expect(describeCondition(isIn("scheme", ["idex"]), { ...labels, value: (_f, v) => (v === "idex" ? "iDEX" : v) })).toBe("scheme is iDEX");
  });
});

describe("inputsIn and inputKnown", () => {
  it("lists each question and fact once, in order", () => {
    const c = all(fact("energetic_item"), any(answerIs("platform:Q-1", true), isIn("test_family", ["rocket"])), not(fact("energetic_item")), answerIs("platform:Q-1", false));
    expect(inputsIn(c)).toEqual([
      { kind: "fact", fact: "energetic_item" }, { kind: "question", qid: "platform:Q-1" }, { kind: "fact", fact: "test_family" }
    ]);
    expect(inputsIn(always())).toEqual([]);
  });

  it("knows which inputs the facts already answer", () => {
    expect(inputKnown({ kind: "fact", fact: "energetic_item" }, { energeticItem: false })).toBe(true);
    expect(inputKnown({ kind: "fact", fact: "energetic_item" }, {})).toBe(false);
    expect(inputKnown({ kind: "question", qid: "platform:Q-1" }, { answers: { "platform:Q-1": false } })).toBe(true);
    expect(inputKnown({ kind: "question", qid: "platform:Q-1" }, { answers: {} })).toBe(false);
    expect(inputKnown({ kind: "fact", fact: "test_family" }, { testFamilies: [] })).toBe(true);
  });
});

describe("builder helpers", () => {
  it("builds always, a single row, all and any", () => {
    expect(buildCondition("always", [{ kind: "fact", fact: "energetic_item", is: true }])).toEqual(always());
    expect(buildCondition("all", [])).toEqual(always());
    expect(buildCondition("all", [{ kind: "fact", fact: "energetic_item", is: true }])).toEqual(fact("energetic_item"));
    expect(buildCondition("any", [{ kind: "fact", fact: "energetic_item", is: false }, { kind: "in", fact: "scheme", values: [" idex "], is: true }]))
      .toEqual(any(not(fact("energetic_item")), isIn("scheme", ["idex"])));
    expect(buildCondition("all", [{ kind: "answer", question: "platform:Q-1", is: false }])).toEqual(not(answerIs("platform:Q-1", true)));
  });

  it("round trips what the builder makes, and gives up on deeper data", () => {
    const rows: BuilderRow[] = [
      { kind: "fact", fact: "funded_scheme", is: true }, { kind: "in", fact: "test_family", values: ["rocket"], is: false }, { kind: "answer", question: "platform:Q-1", is: true }
    ];
    for (const mode of ["all", "any"] as const) {
      const c = buildCondition(mode, rows);
      expect(parseBuilder(c)).toEqual({ mode, rows });
      expect(validateCondition(c, { knownQuestions: known })).toEqual([]);
    }
    expect(parseBuilder(always())).toEqual({ mode: "always", rows: [] });
    expect(parseBuilder(all(any(always())))).toBeNull();
  });
});

describe("norm helpers", () => {
  it("norm trims, lower-cases and collapses spaces", () => {
    expect(norm("  Rocket   Motor ")).toBe("rocket motor");
  });
  it("looseKey also ignores spaces, hyphens and underscores but not digits or dots", () => {
    expect(looseKey("155 mm")).toBe(looseKey("155mm"));
    expect(looseKey("155-MM")).toBe("155mm");
    expect(looseKey("5.56")).not.toBe(looseKey("556"));
  });
  it("tidy keeps case", () => {
    expect(tidy("  Static   Firing ")).toBe("Static Firing");
  });
});
