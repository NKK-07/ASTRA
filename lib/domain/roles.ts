import type { RoleKey, StdFacilityRole } from "./types";

type FixedRole = Exclude<RoleKey, `custom:${string}`>;

export const ROLE_LABELS: Record<FixedRole, string> = {
  platform_admin: "Platform admin",
  mod_oversight: "MoD oversight",
  firm_admin: "Firm admin",
  facility_owner: "Facility owner",
  operator: "Operator",
  safety_officer: "Safety officer",
  range_officer: "Range officer",
  qa_liaison: "QA liaison",
  range_authority: "Range authority"
};

/** One plain sentence per role, from the permissions matrix in docs/plan.md section 4.1. */
export const ROLE_DESCRIPTIONS: Record<FixedRole, string> = {
  platform_admin: "Verifies firms and facilities, confirms range authority appointments, publishes the platform checklist and keeps backups.",
  mod_oversight: "Sees aggregate demand, window queues and the audit log. Cannot verify or approve anything.",
  firm_admin: "Manages the firm's profile, documents and products, applies to facilities, answers requests and asks for slots.",
  facility_owner: "Manages the facility profile, tests, staff and checklist, and can decide applications.",
  operator: "Reviews applications, raises requests, decides applications, reviews milestone evidence and runs trial records.",
  safety_officer: "Reviews applications for safety, raises requests, adds record files and signs off as safety officer.",
  range_officer: "Reviews applications, raises requests, creates trial records, enters results and seals records.",
  qa_liaison: "Reviews applications and raises requests, and signs off as QA liaison where a test requires it.",
  range_authority: "Sets the priority rule and opens, allocates and publishes the reserved window. Needs admin confirmation first."
};

export const STD_FACILITY_ROLES: StdFacilityRole[] = ["facility_owner", "operator", "safety_officer", "range_officer", "qa_liaison", "range_authority"];

/** Label for any role key; custom roles use the label stored on the facility. */
export function roleLabel(role: RoleKey, customRoles: { key: string; label: string }[] = []): string {
  if (role.startsWith("custom:")) return customRoles.find((r) => r.key === role)?.label ?? role.slice(7);
  return ROLE_LABELS[role as FixedRole];
}
