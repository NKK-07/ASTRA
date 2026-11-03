// What the rules say about an application to one facility (docs/plan.md M3-05). Pure: no domain imports, no I/O. Each ruling
// states its outcome in words and where it comes from: the public statement on the revised SOP, the facility's own published
// checklist, or the platform defaults. No rupee amounts appear anywhere; the SOP is cited only through the public statement.
import type { FacilityKind } from "./reference";

export const SOP_PUBLIC_CITATION = "Ministry of Defence statement on the revised SOP, 7 Oct 2026 (as reported by IANS)";

export type RulingSource =
  | { kind: "sop_public"; citation: string }
  | { kind: "facility_rule"; facility: string; checklistVersion: number }
  | { kind: "platform_default"; version: number };

export interface Ruling {
  /** Stable key for lists. */
  id: "charges" | "slot" | "capability" | "exclusions" | "disputes";
  /** Said in words, never by an icon alone. */
  outcome: "yes" | "no" | "note";
  title: string;
  text: string;
  source: RulingSource;
}

export interface RulingsInput {
  facilityKind: FacilityKind;
  facilityName: string;
  /** Version of the facility's published checklist; 0 when none is published. */
  checklistVersion: number;
  /** True for a funded scheme (iDEX, TDF, Make and similar), false for own initiative, null while not yet chosen. */
  funded: boolean | null;
  /** True when the firm has chosen its tests, so the ruling can say "the selected tests". */
  testsKnown: boolean;
  /** Number of tests the facility runs, used when the firm has not chosen tests yet. */
  testCount?: number;
  excludedItems: string;
}

const sop: RulingSource = { kind: "sop_public", citation: SOP_PUBLIC_CITATION };

export function rulings(input: RulingsInput): Ruling[] {
  const { facilityKind, facilityName, checklistVersion, funded, testsKnown, testCount } = input;
  const own: RulingSource = { kind: "facility_rule", facility: facilityName, checklistVersion };
  const out: Ruling[] = [];

  if (funded === true) {
    out.push({
      id: "charges", outcome: "yes", title: "Testing charges waived", source: sop,
      text: "The revised SOP waives proof and testing charges for iDEX, TDF, Make and other MoD developmental projects. The facility checks your sanction letter."
    });
  } else if (funded === false) {
    out.push({
      id: "charges", outcome: "note", title: "Charges may apply", source: sop,
      text: `The SOP sets out a procedure for calculating and paying charges wherever applicable. ${facilityName} has not published a rate card on AstraTest.`
    });
  } else {
    out.push({
      id: "charges", outcome: "note", title: "Waiver depends on your scheme", source: sop,
      text: "The revised SOP waives proof and testing charges for iDEX, TDF, Make and other MoD developmental projects. Whether this applies to you depends on the scheme you choose when you apply."
    });
  }

  if (facilityKind === "proof_range") {
    out.push({
      id: "slot", outcome: "yes", title: "Eligible to request the reserved quarterly slot", source: sop,
      text: "The SOP reserves three days per quarter at proof ranges for government-sponsored developmental projects and for developmental projects industry runs on its own initiative."
    });
  } else {
    out.push({
      id: "slot", outcome: "note", title: "Booked with the facility directly", source: sop,
      text: "The reserved quarterly slot applies to proof ranges only. The trial date is agreed with the facility after approval."
    });
  }

  const n = testCount;
  out.push({
    id: "capability", outcome: "yes", source: own,
    title: testsKnown ? "Runs the selected tests" : n === undefined ? "Runs the tests listed on this page" : `Runs ${n} ${n === 1 ? "test" : "tests"}`,
    text: `${facilityName} has defined ${testsKnown ? "these tests" : "its tests"} on AstraTest.`
  });

  if (input.excludedItems.trim()) {
    out.push({ id: "exclusions", outcome: "note", title: "Items this facility does not accept", text: input.excludedItems.trim(), source: own });
  }

  out.push({
    id: "disputes", outcome: "note", title: "Disputes go to conciliation", source: sop,
    text: "The revised SOP replaces arbitration with a conciliation agreement clause."
  });
  return out;
}

/** The source line under a ruling, as one plain sentence. */
export function sourceLine(source: RulingSource): string {
  switch (source.kind) {
    case "sop_public": return `Source: SOP (public statement): ${source.citation}`;
    case "facility_rule": return source.checklistVersion > 0 ? `Source: ${source.facility} rule, checklist v${source.checklistVersion}` : `Source: ${source.facility} rule, no checklist published yet`;
    case "platform_default": return `Source: Platform default v${source.version}`;
  }
}

export const OUTCOME_WORD: Record<Ruling["outcome"], string> = { yes: "Yes", no: "No", note: "Note" };
