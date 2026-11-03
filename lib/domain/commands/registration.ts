// Registering a firm or a facility, and resubmitting after a rejection. See docs/plan.md 5.3 and 5.4.
//
// Registration is the one thing a person without a session may do once the platform exists, so registerFirm and
// registerFacility are listed as public in tests/permissions.test.ts. They create the account when the registrant has none
// (the passcode was hashed in the browser before dispatch), the organisation in status "pending", the registrant's
// membership and the files they uploaded. Nothing here verifies anything: a platform admin does that (commands/platform.ts).
import { DEFAULT_WEIGHTS } from "../../core/scheduler";
import { FACILITY_KINDS, FIRM_DOC_TYPES, FIRM_TYPES, OWNING_BODIES } from "../../core/reference";
import type { PasscodeHash } from "../../core/passcode";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput, type FileInput } from "../files";
import { nextId } from "../ids";
import { assertCan, can } from "../permissions";
import { actorStamp } from "../stamp";
import type {
  Account, ActorStamp, Address, ChecklistLayer, Db, FacilityKind, FacilityOrg, FileRef, FirmDocType, FirmOrg, FirmType, Id,
  Membership, OwningBody, PriorityRule, RoleKey
} from "../types";
import { assertEmail, assertName, createAccount, type NewAccountInput } from "./auth";
import type { Command, Ctx } from "./types";

export const PLATFORM_NOT_SET_UP_MESSAGE = "The platform has not been set up yet. Ask the platform administrator to set it up first.";
export const RULE_V1_NOTE = "AstraTest defaults, not SOP";
export const REGISTERED_NOTE = "Registered for verification";
export const MAX_EVIDENCE_FILES = 10;

/** The kinds of document a firm may attach as registration evidence (plan 5.3 step 3). */
export const EVIDENCE_DOC_TYPES = ["pan", "incorporation", "gst", "address_proof", "other"] as const satisfies readonly FirmDocType[];

/** Either a brand-new account (its passcode already hashed) or the account the person is signed in with. */
export type RegistrantInput = ({ mode: "new" } & NewAccountInput) | { mode: "existing" };

export interface AddressInput { line1: string; line2?: string; city: string; state: string; pin: string }

export interface EvidenceInput { file: FileInput; docType: FirmDocType; title?: string }

export interface RegisterFirmInput {
  registrant: RegistrantInput;
  firm: {
    name: string; firmType: FirmType; firmTypeOther?: string;
    address: AddressInput;
    pan: string; cin?: string; gst?: string;
    signatory: { name: string; designation: string; email?: string };
  };
  evidence: EvidenceInput[];
}

export interface RegisterFacilityInput {
  registrant: RegistrantInput;
  facility: {
    name: string; owningBody: OwningBody; owningBodyOther?: string; facilityKind: FacilityKind;
    location: AddressInput;
    nodalOfficer: { name: string; designation: string; email: string; phone?: string };
    description?: string;
  };
  authorisingLetter: FileInput;
}

// ---------- small validators ----------

export function text(label: string, value: unknown, opts: { max: number; required?: boolean }): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) {
    if (opts.required === false) return "";
    throw new DomainError("invalid", `${label} is required.`);
  }
  if (v.length > opts.max) throw new DomainError("invalid", `${label} can be at most ${opts.max} characters.`);
  return v;
}

export const optionalText = (label: string, value: unknown, max: number): string | undefined => text(label, value, { max, required: false }) || undefined;

export function address(label: string, a: unknown): Address {
  const x = (a ?? {}) as Partial<AddressInput>;
  const line1 = text(`${label}: address line 1`, x.line1, { max: 200 });
  const line2 = optionalText(`${label}: address line 2`, x.line2, 200);
  const city = text(`${label}: city`, x.city, { max: 80 });
  const state = text(`${label}: state`, x.state, { max: 80 });
  const pin = text(`${label}: PIN code`, x.pin, { max: 6 });
  if (!/^\d{6}$/.test(pin)) throw new DomainError("invalid", `${label}: the PIN code must be 6 digits.`);
  return { line1, ...(line2 ? { line2 } : {}), city, state, pin };
}

const platformIsSetUp = (db: Db): boolean => db.memberships.some((m) => m.grants.some((g) => g.role === "platform_admin"));

/** The account that registers: created now, or the one signed in. Throws when neither is possible. */
function resolveRegistrant(db: Db, ctx: Ctx, registrant: RegistrantInput | undefined): Account {
  if (!platformIsSetUp(db)) throw new DomainError("conflict", PLATFORM_NOT_SET_UP_MESSAGE);
  if (registrant?.mode === "existing") {
    const account = ctx.actor ? db.accounts.find((a) => a.id === ctx.actor!.accountId) : undefined;
    if (!account || account.disabled) throw new DomainError("forbidden", "Sign in first, or register with a new account.");
    if (account.mustChangePasscode) throw new DomainError("forbidden", "Choose a new passcode first.");
    return account;
  }
  if (registrant?.mode === "new") return createAccount(db, ctx.now, registrant, { createdBy: null, mustChangePasscode: false });
  throw new DomainError("invalid", "Say which account is registering.");
}

function stampFor(account: Account, org: { id: Id; name: string; kind: "firm" | "facility" }, role: RoleKey): ActorStamp {
  return { accountId: account.id, name: account.name, orgId: org.id, orgName: org.name, orgKind: org.kind, roles: [role] };
}

function joinOrg(db: Db, ctx: Ctx, account: Account, orgId: Id, role: "firm_admin" | "facility_owner", by: ActorStamp): Membership {
  const membership: Membership = {
    id: nextId(db, "MEM"), accountId: account.id, orgId, createdAt: ctx.now,
    grants: [{ role, status: "active", grantedBy: by, grantedAt: ctx.now }]
  };
  db.memberships.push(membership);
  return membership;
}

// ---------- registerFirm ----------

/** Registers a firm: pending verification, the registrant becomes its firm admin. PAN is the only identifier required. */
export const registerFirm: Command<RegisterFirmInput, { accountId: Id; firmId: Id }> = (db, ctx, input) => {
  if (!platformIsSetUp(db)) throw new DomainError("conflict", PLATFORM_NOT_SET_UP_MESSAGE);

  // Validate everything that does not touch the database first, so a bad form never creates an account.
  const f = input?.firm;
  const name = assertName("Firm name", f?.name);
  const firmType = f?.firmType;
  if (!FIRM_TYPES.some((t) => t.id === firmType)) throw new DomainError("invalid", "Choose the type of firm.");
  const firmTypeOther = firmType === "other" ? text("Firm type", f?.firmTypeOther, { max: 80 }) : undefined;
  const addr = address("Firm", f?.address);
  const pan = text("PAN", f?.pan, { max: 20 }).toUpperCase(); // a PAN that does not look like one is hinted in the form, never refused
  const cin = optionalText("CIN", f?.cin, 30)?.toUpperCase();
  const gst = optionalText("GST number", f?.gst, 30)?.toUpperCase();
  const signatoryEmail = optionalText("Signatory email", f?.signatory?.email, 200);
  if (signatoryEmail) assertEmail(signatoryEmail);
  const signatory = {
    name: text("Signatory name", f?.signatory?.name, { max: 120 }),
    designation: text("Signatory designation", f?.signatory?.designation, { max: 80 }),
    ...(signatoryEmail ? { email: signatoryEmail.toLowerCase() } : {})
  };
  const evidence = input?.evidence;
  if (!Array.isArray(evidence) || evidence.length === 0) throw new DomainError("invalid", "Add at least one evidence file, for example a copy of the PAN card.");
  if (evidence.length > MAX_EVIDENCE_FILES) throw new DomainError("invalid", `Add at most ${MAX_EVIDENCE_FILES} evidence files.`);
  for (const e of evidence) {
    if (!(EVIDENCE_DOC_TYPES as readonly string[]).includes(e?.docType)) throw new DomainError("invalid", "Choose what each evidence file is.");
    text("Evidence title", e.title, { max: 120, required: false });
  }

  const account = resolveRegistrant(db, ctx, input.registrant);
  const firmId = nextId(db, "ORG");
  const by = stampFor(account, { id: firmId, name, kind: "firm" }, "firm_admin");

  const docIds: Id[] = [];
  for (const e of evidence) {
    const file: FileRef = fileRefFromInput(e.file, account.id, ctx.now);
    const id = nextId(db, "DOC");
    docIds.push(id);
    db.firmDocuments.push({
      id, firmId, type: e.docType, title: optionalText("Evidence title", e.title, 120) ?? FIRM_DOC_TYPES[e.docType],
      file, archived: false, createdAt: ctx.now, createdBy: by
    });
  }

  const firm: FirmOrg = {
    id: firmId, kind: "firm", name, createdAt: ctx.now, createdBy: account.id,
    verification: { status: "pending", history: [{ kind: "registered", note: REGISTERED_NOTE, by, at: ctx.now }] },
    firmType: firmType as FirmType, ...(firmTypeOther ? { firmTypeOther } : {}),
    address: addr, pan, ...(cin ? { cin } : {}), ...(gst ? { gst } : {}),
    signatory, evidenceDocIds: docIds
  };
  db.orgs.push(firm);
  joinOrg(db, ctx, account, firmId, "firm_admin", by);

  appendAudit(db, ctx, "org.registered", { kind: "org", id: firmId }, { org: name, orgKind: "firm" }, { firmId }, { actorOverride: { accountId: account.id, orgId: firmId } });
  return { accountId: account.id, firmId };
};

// ---------- registerFacility ----------

/**
 * Registers a facility: pending verification, the registrant becomes its owner. Also creates the facility's empty
 * checklist layer and priority rule version 1 (AstraTest defaults, not SOP; created by nobody).
 */
export const registerFacility: Command<RegisterFacilityInput, { accountId: Id; facilityId: Id }> = (db, ctx, input) => {
  if (!platformIsSetUp(db)) throw new DomainError("conflict", PLATFORM_NOT_SET_UP_MESSAGE);

  const f = input?.facility;
  const name = assertName("Facility name", f?.name);
  const owningBody = f?.owningBody;
  if (!OWNING_BODIES.some((b) => b.id === owningBody)) throw new DomainError("invalid", "Choose the body that owns the facility.");
  const owningBodyOther = owningBody === "Other" ? text("Owning body", f?.owningBodyOther, { max: 80 }) : undefined;
  const facilityKind = f?.facilityKind;
  if (!FACILITY_KINDS.some((k) => k.id === facilityKind)) throw new DomainError("invalid", "Choose the kind of facility.");
  const location = address("Facility", f?.location);
  const phone = optionalText("Nodal officer phone", f?.nodalOfficer?.phone, 20);
  const nodalOfficer = {
    name: text("Nodal officer name", f?.nodalOfficer?.name, { max: 120 }),
    designation: text("Nodal officer designation", f?.nodalOfficer?.designation, { max: 80 }),
    email: assertEmail(f?.nodalOfficer?.email),
    ...(phone ? { phone } : {})
  };
  const description = text("Description", f?.description, { max: 1000, required: false });
  if (!input?.authorisingLetter) throw new DomainError("invalid", "Add the authorising letter.");

  const account = resolveRegistrant(db, ctx, input.registrant);
  const facilityId = nextId(db, "ORG");
  const by = stampFor(account, { id: facilityId, name, kind: "facility" }, "facility_owner");
  const authorisingLetter = fileRefFromInput(input.authorisingLetter, account.id, ctx.now);

  const facility: FacilityOrg = {
    id: facilityId, kind: "facility", name, createdAt: ctx.now, createdBy: account.id,
    verification: { status: "pending", history: [{ kind: "registered", note: REGISTERED_NOTE, by, at: ctx.now }] },
    owningBody: owningBody as OwningBody, ...(owningBodyOther ? { owningBodyOther } : {}),
    facilityKind: facilityKind as FacilityKind, location, nodalOfficer, authorisingLetter, description,
    excludedItems: "", safetyLimits: "", numericLimits: [],
    batching: { calibres: [], instrumentation: [], safetyTemplates: [] },
    customRoles: [], settings: { firmMayAddRecordFiles: true }
  };
  db.orgs.push(facility);
  joinOrg(db, ctx, account, facilityId, "facility_owner", by);

  const layer: ChecklistLayer = {
    id: facilityId, kind: "facility", facilityId, draft: { lines: [], questions: [], overrides: [] }, versions: [], nextLineNo: 1, nextQuestionNo: 1
  };
  db.checklistLayers.push(layer);
  const rule: PriorityRule = {
    facilityId, version: 1, weights: { ...DEFAULT_WEIGHTS }, perFirmCap: null, batching: true,
    note: RULE_V1_NOTE, createdAt: ctx.now, createdBy: null
  };
  db.priorityRules.push(rule);

  appendAudit(db, ctx, "org.registered", { kind: "org", id: facilityId }, { org: name, orgKind: "facility" }, { facilityId }, { actorOverride: { accountId: account.id, orgId: facilityId } });
  return { accountId: account.id, facilityId };
};

// ---------- resubmitRegistration ----------

export const MAX_NOTE_LENGTH = 500;

/**
 * After a rejection the organisation's own firm admin (or facility owner) says what changed and asks again. The
 * organisation goes back to "pending"; its history keeps the rejection and the resubmission (append-only).
 * Acts on the organisation the person is currently acting for.
 */
export const resubmitRegistration: Command<{ note: string }> = (db, ctx, input) => {
  // The capability is checked before the input is read. A firm admin or a facility owner passes; anyone else is refused with the reason.
  if (!can(db, ctx.actor, "firm.edit_profile") && !can(db, ctx.actor, "facility.edit_profile")) assertCan(db, ctx.actor, "firm.edit_profile");
  const org = db.orgs.find((o) => o.id === ctx.actor!.orgId);
  if (!org || (org.kind !== "firm" && org.kind !== "facility")) throw new DomainError("forbidden", "Only a firm or a facility can be resubmitted.");
  if (org.verification.status !== "rejected") {
    throw new DomainError("not_allowed_in_state", org.verification.status === "pending" ? "This registration is already waiting for verification." : "This registration is already verified.");
  }
  const note = text("What changed", input?.note, { max: MAX_NOTE_LENGTH });
  const by = actorStamp(db, ctx.actor!);
  org.verification.history.push({ kind: "resubmitted", note, by, at: ctx.now });
  org.verification.status = "pending";
  appendAudit(db, ctx, "org.resubmitted", { kind: "org", id: org.id }, { org: org.name }, org.kind === "firm" ? { firmId: org.id } : { facilityId: org.id });
};

