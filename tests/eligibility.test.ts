// M3-05: the rulings shown to a firm (docs/plan.md M3-05). Pure function; the list component is rendered to static markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import RulingsList from "@/components/RulingsList";
import { OUTCOME_WORD, rulings, SOP_PUBLIC_CITATION, sourceLine, type Ruling, type RulingsInput } from "@/lib/core/eligibility";

const base: RulingsInput = { facilityKind: "proof_range", facilityName: "Proof Range A", checklistVersion: 2, funded: true, testsKnown: true, excludedItems: "" };
const byId = (list: Ruling[], id: Ruling["id"]) => list.find((r) => r.id === id);
const everything = (list: Ruling[]) => JSON.stringify(list);

describe("rulings", () => {
  it("a funded scheme waives charges and cites the public statement, never an SOP section", () => {
    const r = byId(rulings(base), "charges")!;
    expect(r).toEqual({
      id: "charges", outcome: "yes", title: "Testing charges waived",
      text: "The revised SOP waives proof and testing charges for iDEX, TDF, Make and other MoD developmental projects. The facility checks your sanction letter.",
      source: { kind: "sop_public", citation: SOP_PUBLIC_CITATION }
    });
    expect(SOP_PUBLIC_CITATION).toBe("Ministry of Defence statement on the revised SOP, 7 Oct 2026 (as reported by IANS)");
    for (const funded of [true, false, null]) expect(everything(rulings({ ...base, funded }))).not.toContain(["SOP", String.fromCharCode(0xa7)].join(" "));
  });

  it("own initiative says charges may apply and that the facility has no rate card; an unknown scheme says it depends", () => {
    expect(byId(rulings({ ...base, funded: false }), "charges")).toMatchObject({
      outcome: "note", title: "Charges may apply", source: { kind: "sop_public" },
      text: "The SOP sets out a procedure for calculating and paying charges wherever applicable. Proof Range A has not published a rate card on AstraTest."
    });
    expect(byId(rulings({ ...base, funded: null }), "charges")).toMatchObject({ outcome: "note", title: "Waiver depends on your scheme", source: { kind: "sop_public", citation: SOP_PUBLIC_CITATION } });
  });

  it("a proof range may request the reserved quarterly slot; every other kind is booked directly", () => {
    expect(byId(rulings(base), "slot")).toMatchObject({
      outcome: "yes", title: "Eligible to request the reserved quarterly slot", source: { kind: "sop_public" },
      text: "The SOP reserves three days per quarter at proof ranges for government-sponsored developmental projects and for developmental projects industry runs on its own initiative."
    });
    for (const facilityKind of ["lab", "field_firing_range", "test_range"] as const) {
      expect(byId(rulings({ ...base, facilityKind }), "slot")).toMatchObject({
        outcome: "note", title: "Booked with the facility directly",
        text: "The reserved quarterly slot applies to proof ranges only. The trial date is agreed with the facility after approval."
      });
    }
  });

  it("the capability ruling is the facility's rule and carries the facility name and the checklist version", () => {
    const known = byId(rulings(base), "capability")!;
    expect(known).toMatchObject({ title: "Runs the selected tests", source: { kind: "facility_rule", facility: "Proof Range A", checklistVersion: 2 } });
    expect(byId(rulings({ ...base, testsKnown: false, testCount: 3 }), "capability")!.title).toBe("Runs 3 tests");
    expect(byId(rulings({ ...base, testsKnown: false, testCount: 1 }), "capability")!.title).toBe("Runs 1 test");
    expect(sourceLine(known.source)).toBe("Source: Proof Range A rule, checklist v2");
  });

  it("lists exclusions only when the facility set some, and disputes always", () => {
    expect(byId(rulings(base), "exclusions")).toBeUndefined();
    expect(byId(rulings({ ...base, excludedItems: "   " }), "exclusions")).toBeUndefined();
    expect(byId(rulings({ ...base, excludedItems: " No nuclear items " }), "exclusions")).toEqual({
      id: "exclusions", outcome: "note", title: "Items this facility does not accept", text: "No nuclear items",
      source: { kind: "facility_rule", facility: "Proof Range A", checklistVersion: 2 }
    });
    expect(byId(rulings(base), "disputes")).toEqual({
      id: "disputes", outcome: "note", title: "Disputes go to conciliation",
      text: "The revised SOP replaces arbitration with a conciliation agreement clause.", source: { kind: "sop_public", citation: SOP_PUBLIC_CITATION }
    });
    expect(rulings({ ...base, excludedItems: "x" }).map((r) => r.id)).toEqual(["charges", "slot", "capability", "exclusions", "disputes"]);
  });

  it("never mentions a rupee amount", () => {
    for (const funded of [true, false, null]) {
      for (const facilityKind of ["proof_range", "lab"] as const) {
        const text = everything(rulings({ ...base, funded, facilityKind, excludedItems: "No nuclear items" }));
        expect(text).not.toMatch(/₹|\bRs\.?\s?\d|\bINR\b|\bcrore\b|\blakh\b|\d[\d,]*\s?(rupees|per day|per hour)/i);
      }
    }
  });

  it("is deterministic and does not change its input", () => {
    const input = { ...base };
    expect(rulings(input)).toEqual(rulings(input));
    expect(input).toEqual(base);
  });
});

describe("sourceLine", () => {
  it("writes each kind of source as one plain sentence", () => {
    expect(sourceLine({ kind: "sop_public", citation: SOP_PUBLIC_CITATION })).toBe(`Source: SOP (public statement): ${SOP_PUBLIC_CITATION}`);
    expect(sourceLine({ kind: "facility_rule", facility: "Proof Range A", checklistVersion: 1 })).toBe("Source: Proof Range A rule, checklist v1");
    expect(sourceLine({ kind: "platform_default", version: 3 })).toBe("Source: Platform default v3");
    expect(sourceLine({ kind: "facility_rule", facility: "Proof Range A", checklistVersion: 0 })).toBe("Source: Proof Range A rule, no checklist published yet");
  });
  it("has a word for each outcome", () => {
    expect(OUTCOME_WORD).toEqual({ yes: "Yes", no: "No", note: "Note" });
  });
});

describe("RulingsList", () => {
  it("shows the outcome as a word, the ruling and its source line", () => {
    const html = renderToStaticMarkup(createElement(RulingsList, { rulings: rulings({ ...base, funded: true, excludedItems: "No nuclear items" }) }));
    expect(html).toContain(">Yes</span>");
    expect(html).toContain(">Note</span>");
    expect(html).toContain("<b>Testing charges waived</b>");
    expect(html).toContain(`Source: SOP (public statement): ${SOP_PUBLIC_CITATION}`);
    expect(html).toContain("Source: Proof Range A rule, checklist v2");
    expect(html).toContain('class="small muted"');
  });
  it("renders a No outcome in words and nothing for an empty list", () => {
    const no: Ruling = { id: "slot", outcome: "no", title: "Not eligible", text: "t", source: { kind: "platform_default", version: 1 } };
    expect(renderToStaticMarkup(createElement(RulingsList, { rulings: [no] }))).toContain(">No</span>");
    expect(renderToStaticMarkup(createElement(RulingsList, { rulings: [] }))).toBe("");
  });
});
