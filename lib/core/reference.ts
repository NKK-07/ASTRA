// Reference data: enumerations and label lists. Nothing here is sample data.
// Suggestion lists are optional hints a facility or firm may pick from or ignore.

export type SchemeId = "idex" | "tdf" | "make1" | "make2" | "mod_dev" | "own";
export type FirmType = "startup" | "msme" | "dpsu" | "large" | "proprietorship" | "other";
export type OwningBody = "DRDO" | "DGQA" | "DGAQA" | "DTIS" | "Army" | "Navy" | "IAF" | "Other";
export type FacilityKind = "lab" | "proof_range" | "field_firing_range" | "test_range";

export const FIRM_TYPES: { id: FirmType; label: string }[] = [
  { id: "startup", label: "Startup" },
  { id: "msme", label: "MSME" },
  { id: "dpsu", label: "Defence public sector undertaking" },
  { id: "large", label: "Large company" },
  { id: "proprietorship", label: "Proprietorship" },
  { id: "other", label: "Other" }
];
export const OWNING_BODIES: { id: OwningBody; label: string }[] = [
  { id: "DRDO", label: "DRDO" },
  { id: "DGQA", label: "DGQA" },
  { id: "DGAQA", label: "DGAQA" },
  { id: "DTIS", label: "DTIS" },
  { id: "Army", label: "Army" },
  { id: "Navy", label: "Navy" },
  { id: "IAF", label: "Air Force" },
  { id: "Other", label: "Other" }
];
export const FACILITY_KINDS: { id: FacilityKind; label: string }[] = [
  { id: "lab", label: "Lab" },
  { id: "proof_range", label: "Proof range" },
  { id: "field_firing_range", label: "Field firing range" },
  { id: "test_range", label: "Test range" }
];

/** Scheme names and whether the scheme counts as funded for priority and checklist conditions. */
export const SCHEMES: Record<SchemeId, { name: string; funded: boolean }> = {
  idex: { name: "iDEX", funded: true },
  tdf: { name: "TDF", funded: true },
  make1: { name: "Make-I", funded: true },
  make2: { name: "Make-II", funded: true },
  mod_dev: { name: "Other MoD developmental project", funded: true },
  own: { name: "Own initiative", funded: false }
};

export const STANDARD_SUGGESTIONS: string[] = ["MIL-STD-461G", "MIL-STD-810H", "JSS 55555", "DEF STAN 00-35"];
export const TEST_FAMILY_SUGGESTIONS: string[] = ["emc", "environmental", "flight", "rf", "proof", "rocket", "explosive"];
export const PRODUCT_CATEGORY_SUGGESTIONS: string[] = ["UAS", "Munition", "Fuze", "Rocket", "Communication", "Electronic warfare", "Vehicle", "Small arms"];

export const FIRM_DOC_TYPES: Record<string, string> = {
  pan: "PAN",
  gst: "GST registration",
  cin: "Company registration (CIN)",
  incorporation: "Incorporation certificate",
  address_proof: "Address proof",
  dpiit: "DPIIT recognition",
  udyam: "Udyam (MSME) registration",
  iso9001: "ISO 9001 certificate",
  dgqa_vendor: "DGQA vendor registration",
  dgaqa_vendor: "DGAQA vendor registration",
  drdo_partner: "DRDO industry partner registration",
  peso_licence: "PESO licence",
  sanction_letter: "Sanction letter",
  milestone_schedule: "Milestone schedule",
  financials: "Financial statements",
  drawing: "Drawing",
  spec_sheet: "Specification sheet",
  msds: "Safety data sheet (MSDS)",
  other: "Other document"
};
