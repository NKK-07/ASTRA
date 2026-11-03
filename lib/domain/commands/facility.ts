// A facility's own definitions (docs/plan.md 6.1, M2-06 and M2-07): its profile, the controlled lists batching reads, and its tests.
// Every command acts for the facility the person is signed in to; none takes a facility id.
import { looseKey, norm, tidy } from "../../core/norm";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { assertOwnFacilityCap } from "../permissions";
import { STD_FACILITY_ROLES } from "../roles";
import type { FacilityOrg, FacilityTest, Id, SignoffRole } from "../types";
import { assertEmail } from "./auth";
import { address, optionalText, text, type AddressInput } from "./registration";
import type { Command } from "./types";

// ---------- profile (M2-06) ----------

export const MAX_NUMERIC_LIMITS = 20;

export interface UpdateFacilityProfileInput {
  description?: string;
  location?: AddressInput;
  nodalOfficer?: { name: string; designation: string; email: string; phone?: string };
  /** Free text: the kinds of item this facility will not accept. */
  excludedItems?: string;
  safetyLimits?: string;
  /** Shown to firms; never enforced. */
  numericLimits?: { label: string; value: number; unit: string }[];
  firmMayAddRecordFiles?: boolean;
}

/**
 * The facility owner edits the profile firms read. Only the fields sent change. Name, owning body and kind are the
 * identity a platform admin verified, so they are not edited here.
 */
export const updateFacilityProfile: Command<UpdateFacilityProfileInput> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_profile");
  const i = (input ?? {}) as UpdateFacilityProfileInput;

  const next: Partial<FacilityOrg> = {};
  if (i.description !== undefined) next.description = text("Description", i.description, { max: 1000, required: false });
  if (i.excludedItems !== undefined) next.excludedItems = text("Items not accepted", i.excludedItems, { max: 1000, required: false });
  if (i.safetyLimits !== undefined) next.safetyLimits = text("Safety limits", i.safetyLimits, { max: 1000, required: false });
  if (i.location !== undefined) next.location = address("Facility", i.location);
  if (i.nodalOfficer !== undefined) {
    const phone = optionalText("Nodal officer phone", i.nodalOfficer?.phone, 20);
    next.nodalOfficer = {
      name: text("Nodal officer name", i.nodalOfficer?.name, { max: 120 }),
      designation: text("Nodal officer designation", i.nodalOfficer?.designation, { max: 80 }),
      email: assertEmail(i.nodalOfficer?.email),
      ...(phone ? { phone } : {})
    };
  }
  if (i.numericLimits !== undefined) {
    if (!Array.isArray(i.numericLimits) || i.numericLimits.length > MAX_NUMERIC_LIMITS) throw new DomainError("invalid", `List at most ${MAX_NUMERIC_LIMITS} limits.`);
    next.numericLimits = i.numericLimits.map((l, n) => {
      const label = text(`Limit ${n + 1}: name`, l?.label, { max: 80 });
      if (typeof l.value !== "number" || !Number.isFinite(l.value)) throw new DomainError("invalid", `Limit “${label}” needs a number.`);
      return { label, value: l.value, unit: text(`Limit ${n + 1}: unit`, l.unit, { max: 20, required: false }) };
    });
  }
  if (i.firmMayAddRecordFiles !== undefined && typeof i.firmMayAddRecordFiles !== "boolean") throw new DomainError("invalid", "Say whether firms may add files to a trial record.");

  Object.assign(facility, next);
  if (i.firmMayAddRecordFiles !== undefined) facility.settings.firmMayAddRecordFiles = i.firmMayAddRecordFiles;
  appendAudit(db, ctx, "facility.profile_updated", { kind: "org", id: facility.id }, { org: facility.name }, { facilityId: facility.id });
};

// ---------- batching lists (M2-06) ----------

export const MAX_LIST_ITEMS = 50;
export const MAX_LIST_ITEM_LENGTH = 60;
export type BatchingList = "calibres" | "instrumentation" | "safetyTemplates";
export const BATCHING_LISTS: { key: BatchingList; label: string }[] = [
  { key: "calibres", label: "Calibres" }, { key: "instrumentation", label: "Instrumentation" }, { key: "safetyTemplates", label: "Safety templates" }
];

export interface SaveBatchingListsInput { calibres?: string[]; instrumentation?: string[]; safetyTemplates?: string[] }

/** Tidies one list and refuses near-duplicates: “‘155mm’ duplicates ‘155 mm’”. Blank entries are dropped. */
export function cleanList(label: string, raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new DomainError("invalid", `${label} must be a list.`);
  const out: string[] = [];
  const seen = new Map<string, string>();
  for (const r of raw) {
    const item = tidy(typeof r === "string" ? r : "");
    if (!item) continue;
    if (item.length > MAX_LIST_ITEM_LENGTH) throw new DomainError("invalid", `${label}: ‘${item.slice(0, 20)}…’ is longer than ${MAX_LIST_ITEM_LENGTH} characters.`);
    const earlier = seen.get(looseKey(item));
    if (earlier !== undefined) throw new DomainError("conflict", `‘${item}’ duplicates ‘${earlier}’`);
    seen.set(looseKey(item), item);
    out.push(item);
  }
  if (out.length > MAX_LIST_ITEMS) throw new DomainError("invalid", `${label} can have at most ${MAX_LIST_ITEMS} entries.`);
  return out;
}

/**
 * Replaces the calibre, instrumentation and safety-template lists that slot requests and batching choose from. The
 * lists are controlled so “155 mm” and “155mm” can never become two different batches. An entry that an active test
 * still uses cannot be removed.
 */
export const saveBatchingLists: Command<SaveBatchingListsInput> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_tests");
  const next = { ...facility.batching };
  for (const { key, label } of BATCHING_LISTS) {
    if ((input as Record<string, unknown> | undefined)?.[key] !== undefined) next[key] = cleanList(label, (input as Record<string, unknown>)[key]);
  }
  const tests = db.facilityTests.filter((t) => t.facilityId === facility.id && t.active);
  for (const t of tests) {
    if (t.instrumentation && !next.instrumentation.some((x) => norm(x) === norm(t.instrumentation!))) {
      throw new DomainError("conflict", `‘${t.instrumentation}’ is used by the test ‘${t.name}’. Change the test first.`);
    }
    if (t.safetyTemplate && !next.safetyTemplates.some((x) => norm(x) === norm(t.safetyTemplate!))) {
      throw new DomainError("conflict", `‘${t.safetyTemplate}’ is used by the test ‘${t.name}’. Change the test first.`);
    }
  }
  facility.batching = next;
  appendAudit(db, ctx, "facility.batching_updated", { kind: "org", id: facility.id }, { org: facility.name }, { facilityId: facility.id });
};

// ---------- tests (M2-07) ----------

export const TRIAL_HOURS_MIN = 0.25;
export const TRIAL_HOURS_MAX = 24;
export const MAX_STANDARDS = 20;
export const NAME_REQUIRED = "Name is required";
export const TRIAL_HOURS_MESSAGE = "Trial hours must be between 0.25 and 24";
export const SETUP_HOURS_MESSAGE = "Set-up hours must be between 0 and 24";
export const SIGNOFF_REQUIRED = "Choose at least one sign-off role";

export interface SaveTestInput {
  /** Present when editing an existing test. */
  id?: Id;
  name: string;
  family: string;
  standards?: string[];
  trialHours: number;
  setupHours: number;
  signoffRoles: SignoffRole[];
  acceptanceCriterion?: string;
  instrumentation?: string;
  safetyTemplate?: string;
}

const isHours = (v: unknown, min: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= TRIAL_HOURS_MAX;

/** The spelling used in the facility's own list for a value, or null when the list does not have it. */
const fromList = (list: string[], value: string): string | null => list.find((x) => norm(x) === norm(value)) ?? null;

/** Adds a test, or changes one (give `id`). Needs a name, a family, hours and at least one sign-off role. */
export const saveTest: Command<SaveTestInput, { testId: Id }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_tests");
  const name = tidy(typeof input?.name === "string" ? input.name : "");
  if (!name) throw new DomainError("invalid", NAME_REQUIRED);
  if (name.length > 120) throw new DomainError("invalid", "Name can be at most 120 characters.");
  const family = norm(typeof input.family === "string" ? input.family : "");
  if (!family) throw new DomainError("invalid", "Test family is required");
  if (family.length > 60) throw new DomainError("invalid", "Test family can be at most 60 characters.");
  if (!isHours(input.trialHours, TRIAL_HOURS_MIN)) throw new DomainError("invalid", TRIAL_HOURS_MESSAGE);
  if (!isHours(input.setupHours, 0)) throw new DomainError("invalid", SETUP_HOURS_MESSAGE);

  const roles: SignoffRole[] = [];
  for (const r of Array.isArray(input.signoffRoles) ? input.signoffRoles : []) {
    const ok = r === "firm_representative" || (STD_FACILITY_ROLES as string[]).includes(r) || facility.customRoles.some((c) => c.key === r);
    if (!ok) throw new DomainError("invalid", "A sign-off role does not exist at this facility.");
    if (!roles.includes(r)) roles.push(r);
  }
  if (roles.length === 0) throw new DomainError("invalid", SIGNOFF_REQUIRED);

  const standards: string[] = [];
  for (const s of Array.isArray(input.standards) ? input.standards : []) {
    const v = tidy(typeof s === "string" ? s : "");
    if (!v) continue;
    if (v.length > 80) throw new DomainError("invalid", "A standard can be at most 80 characters.");
    if (!standards.some((x) => norm(x) === norm(v))) standards.push(v);
  }
  if (standards.length > MAX_STANDARDS) throw new DomainError("invalid", `List at most ${MAX_STANDARDS} standards.`);

  const criterion = text("Acceptance criterion", input.acceptanceCriterion, { max: 500, required: false });
  let instrumentation: string | undefined;
  if (typeof input.instrumentation === "string" && input.instrumentation.trim()) {
    instrumentation = fromList(facility.batching.instrumentation, input.instrumentation) ?? undefined;
    if (!instrumentation) throw new DomainError("invalid", "Instrumentation must be one of the facility’s instrumentation list.");
  }
  let safetyTemplate: string | undefined;
  if (typeof input.safetyTemplate === "string" && input.safetyTemplate.trim()) {
    safetyTemplate = fromList(facility.batching.safetyTemplates, input.safetyTemplate) ?? undefined;
    if (!safetyTemplate) throw new DomainError("invalid", "The safety template must be one of the facility’s safety template list.");
  }

  const mine = db.facilityTests.filter((t) => t.facilityId === facility.id);
  const existing = input.id !== undefined ? mine.find((t) => t.id === input.id) : undefined;
  if (input.id !== undefined) {
    if (!existing) throw new DomainError("not_found", "That test does not exist at this facility.");
    if (!existing.active) throw new DomainError("not_allowed_in_state", "This test was removed. Add it again as a new test.");
  }
  const clash = mine.find((t) => t.active && t.id !== existing?.id && norm(t.name) === norm(name));
  if (clash) throw new DomainError("conflict", `A test named ‘${clash.name}’ already exists.`);

  const fields = {
    name, family, standards, trialHours: input.trialHours, setupHours: input.setupHours, signoffRoles: roles,
    ...(criterion ? { acceptanceCriterion: criterion } : {}), ...(instrumentation ? { instrumentation } : {}), ...(safetyTemplate ? { safetyTemplate } : {})
  };
  let test: FacilityTest;
  if (existing) {
    // replace optional fields wholesale so a cleared field is really cleared
    delete existing.acceptanceCriterion; delete existing.instrumentation; delete existing.safetyTemplate;
    Object.assign(existing, fields, { updatedAt: ctx.now });
    test = existing;
  } else {
    test = { id: nextId(db, "TST"), facilityId: facility.id, ...fields, active: true, createdAt: ctx.now, updatedAt: ctx.now };
    db.facilityTests.push(test);
  }
  appendAudit(db, ctx, "test.saved", { kind: "test", id: test.id }, { test: test.name }, { facilityId: facility.id });
  return { testId: test.id };
};

/** “Remove” a test: firms can no longer pick it, but applications that already use it keep it. */
export const deactivateTest: Command<{ id: Id }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.edit_tests");
  const test = db.facilityTests.find((t) => t.id === input?.id && t.facilityId === facility.id);
  if (!test) throw new DomainError("not_found", "That test does not exist at this facility.");
  if (!test.active) throw new DomainError("not_allowed_in_state", "This test was already removed.");
  test.active = false;
  test.updatedAt = ctx.now;
  appendAudit(db, ctx, "test.deactivated", { kind: "test", id: test.id }, { test: test.name }, { facilityId: facility.id });
};
