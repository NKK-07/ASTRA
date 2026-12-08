// The domain model: one JSON-serialisable document (Db) per browser. See docs/plan.md section 3.
import type { ConditionFacts } from "../core/condition";
import type { ChecklistContent, LayerKind, MergedLine, Stage } from "../core/checklist";
import type { FacilityKind, FirmType, OwningBody, SchemeId } from "../core/reference";
import type { AllocRequestInput, AllocationResult, PriorityWeights } from "../core/scheduler";
import type { PasscodeHash } from "../core/passcode";
import type { Seal, VerifyStatus } from "../core/seal";

// Enums live in lib/core/reference.ts; re-exported here so domain code has one import.
export type { FirmType, OwningBody, FacilityKind, SchemeId } from "../core/reference";
export type { Condition, ConditionFacts, ConditionInput } from "../core/condition";
export { STAGE_ORDER } from "../core/checklist";
export type { ChecklistContent, ChecklistLine, ChecklistQuestion, LayerKind, LineOverride, LineType, MergedLine, Requirement, Stage } from "../core/checklist"; // defined in core so the merge engine has no domain import
export type { AllocRequestInput, AllocationResult, PriorityBreakdown, PriorityWeights } from "../core/scheduler";
export type { Seal, VerifyStatus } from "../core/seal"; // defined in core so browser and server share them

// ---------- primitives ----------
export type Id = string;
export type ISODateTime = string; // "2026-11-03T04:45:00.000Z"
export type ISODate = string;     // "2026-11-03", an India calendar date

export interface FileRef {
  sha256: string;                 // 64 lowercase hex; key into the blobs store
  name: string; size: number; mime: string;
  declaredUnclassified: { accountId: Id; at: ISODateTime };
}

/** Who did something, frozen at that moment. Never re-resolved later. */
export interface ActorStamp {
  accountId: Id; name: string;
  orgId: Id; orgName: string; orgKind: OrgKind;
  roles: RoleKey[];               // active roles in that org at that moment
}

// ---------- roles ----------
export type PlatformRole = "platform_admin" | "mod_oversight";
export type FirmRole = "firm_admin";
export type StdFacilityRole = "facility_owner" | "operator" | "safety_officer" | "range_officer" | "qa_liaison" | "range_authority";
export type CustomRole = `custom:${string}`;
export type FacilityRole = StdFacilityRole | CustomRole;
export type RoleKey = PlatformRole | FirmRole | FacilityRole;
export type SignoffRole = FacilityRole | "firm_representative";

// ---------- accounts ----------
export type { PasscodeHash } from "../core/passcode"; // defined in core so the hashing code has no domain import
export interface Account {
  id: Id; name: string;
  email: string;                  // stored lowercased and trimmed; unique
  passcode: PasscodeHash;
  mustChangePasscode: boolean;    // true when created by someone else
  createdAt: ISODateTime;
  createdBy: Id | null;           // account id of the creator; null for self-registration and bootstrap
  disabled: boolean;              // no UI sets it in P0
}

// ---------- organisations ----------
export type OrgKind = "platform" | "firm" | "facility";
export type VerificationStatus = "pending" | "verified" | "rejected";
export interface VerificationEvent {
  kind: "registered" | "verified" | "rejected" | "resubmitted" | "bootstrapped";
  note: string;                   // verified: what was checked; rejected: reason; resubmitted: what changed
  by: ActorStamp; at: ISODateTime;
}
export interface Verification { status: VerificationStatus; history: VerificationEvent[] } // history append-only

interface OrgBase { id: Id; name: string; createdAt: ISODateTime; createdBy: Id; verification: Verification }
export interface PlatformOrg extends OrgBase { kind: "platform" }

export interface Address { line1: string; line2?: string; city: string; state: string; pin: string }
export interface FirmOrg extends OrgBase {
  kind: "firm";
  firmType: FirmType; firmTypeOther?: string;
  address: Address;
  pan: string; cin?: string; gst?: string;      // only PAN is required
  signatory: { name: string; designation: string; email?: string };
  evidenceDocIds: Id[];                         // FirmDocument ids uploaded at registration
}

export interface FacilityOrg extends OrgBase {
  kind: "facility";
  owningBody: OwningBody; owningBodyOther?: string;
  facilityKind: FacilityKind;
  location: Address;
  nodalOfficer: { name: string; designation: string; email: string; phone?: string };
  authorisingLetter: FileRef;
  description: string;
  excludedItems: string;                        // free text: item types not accepted
  safetyLimits: string;                         // free text
  numericLimits: { label: string; value: number; unit: string }[]; // shown, not enforced
  batching: { calibres: string[]; instrumentation: string[]; safetyTemplates: string[] }; // controlled lists
  customRoles: { key: CustomRole; label: string }[];
  settings: { firmMayAddRecordFiles: boolean }; // default true
}
export type Org = PlatformOrg | FirmOrg | FacilityOrg;

// ---------- memberships ----------
export interface RoleGrant {
  role: RoleKey;
  status: "active" | "pending_confirmation" | "refused" | "revoked";
  grantedBy: ActorStamp; grantedAt: ISODateTime;
  decidedBy?: ActorStamp; decidedAt?: ISODateTime; // admin confirmation/refusal, or revocation
  note?: string;
}
export interface Membership { id: Id; accountId: Id; orgId: Id; grants: RoleGrant[]; createdAt: ISODateTime }
// A role is "held" when a grant for it has status "active". range_authority starts as "pending_confirmation".

// ---------- facility tests ----------
export interface FacilityTest {
  id: Id; facilityId: Id;
  name: string;
  family: string;                 // normalised with norm()
  standards: string[];
  trialHours: number;             // range/chamber time per trial, excluding set-up (0.25..24)
  setupHours: number;             // set-up time for this test (0..24)
  signoffRoles: SignoffRole[];    // at least one
  acceptanceCriterion?: string;
  instrumentation?: string;       // must be a value in facility.batching.instrumentation
  safetyTemplate?: string;        // must be a value in facility.batching.safetyTemplates
  active: boolean;                // "remove" sets false; applications keep referencing it
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- checklists ----------
export interface ChecklistVersion extends ChecklistContent { version: number; publishedAt: ISODateTime; publishedBy: ActorStamp }
export interface ChecklistLayer {
  id: Id;                         // "platform", "owner:DRDO", or the facility org id
  kind: LayerKind;
  ownerBody?: OwningBody;
  facilityId?: Id;
  draft: ChecklistContent;
  versions: ChecklistVersion[];   // append-only; version numbers start at 1
  nextLineNo: number; nextQuestionNo: number;
}

// ---------- firm profile ----------
export type FirmDocType =
  | "pan" | "gst" | "cin" | "incorporation" | "address_proof"
  | "dpiit" | "udyam" | "iso9001" | "dgqa_vendor" | "dgaqa_vendor" | "drdo_partner" | "peso_licence"
  | "sanction_letter" | "milestone_schedule" | "financials"
  | "drawing" | "spec_sheet" | "msds" | "other";
export interface FirmDocument {
  id: Id; firmId: Id;
  type: FirmDocType; title: string;
  number?: string; issuer?: string;
  issueDate?: ISODate; expiryDate?: ISODate;
  file: FileRef;
  productId?: Id;                 // drawings/spec sheets/MSDS may belong to a product
  replacesDocId?: Id;             // set when uploaded as a replacement
  archived: boolean;              // archived docs stay readable where already attached
  createdAt: ISODateTime; createdBy: ActorStamp;
}
export type { DocStatus } from "../core/docStatus"; // computed, never stored

export interface SchemeLink {
  id: Id; firmId: Id;
  scheme: Exclude<SchemeId, "own">;
  reference: string;              // sanction number
  endDate?: ISODate;
  sanctionDocId?: Id;
  productIds: Id[];
  createdAt: ISODateTime;
}
export interface Product {
  id: Id; firmId: Id;
  name: string; category: string; description: string; specs: string;
  energetic: boolean | null;      // default answer for applications; null = not stated
  archived: boolean;
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- applications ----------
export type ApplicationStatus =
  | "draft" | "submitted" | "under_review" | "approved" | "rejected" | "completed"
  | "withdrawn";                   // P1; no UI sets it
export type RejectionCategory = "outside_capability" | "incomplete" | "safety" | "eligibility" | "other";



export interface BoundChecklist {  // frozen at submit
  boundAt: ISODateTime;
  versions: { platform: number; owner: number; facility: number }; // 0 = no published version
  facts: ConditionFacts;
  lines: MergedLine[];            // includes non-applicable lines (applies=false) for the record
}

export interface AttachedFile {
  file: FileRef;
  fromDocId?: Id;                 // when picked from the firm profile
  docMeta?: { type: FirmDocType; title: string; issueDate?: ISODate; expiryDate?: ISODate }; // snapshot
  attachedBy: ActorStamp; attachedAt: ISODateTime;
}
export interface LineResponse {
  mergedKey: string;
  files: AttachedFile[];          // file / payment
  text?: string;                  // text
  declaration?: { by: ActorStamp; at: ISODateTime }; // declaration accepted
  waiver?: { reason: string; requestedAt: ISODateTime; decision?: { accepted: boolean; note: string; by: ActorStamp; at: ISODateTime } };
  reopenedAt?: ISODateTime;       // set when a declined skip request re-opens a frozen apply-stage line
  updatedAt: ISODateTime;
}

export interface Application {
  id: Id; firmId: Id; facilityId: Id;
  productId: Id; testIds: Id[];
  schemeLinkId: Id | null;        // null = own initiative
  answers: { energeticItem: boolean | null; custom: Record<string, boolean> };
  status: ApplicationStatus;
  openedStages: Stage[];          // ["apply"] at creation
  responses: Record<string, LineResponse>; // keyed by mergedKey
  bound?: BoundChecklist;         // set at submit
  firmSnapshot?: {                // set at submit: what the facility sees about the firm
    name: string; firmType: FirmType; address: Address; pan: string; cin?: string; gst?: string;
    signatory: FirmOrg["signatory"]; verifiedNote: string;
    recognitions: { type: FirmDocType; title: string; number?: string; issuer?: string; issueDate?: ISODate; expiryDate?: ISODate }[];
  };
  productSnapshot?: { name: string; category: string; description: string; specs: string };
  schemeSnapshot?: { scheme: SchemeId; reference: string; endDate?: ISODate } | null;
  testSnapshot?: { id: Id; name: string; family: string; standards: string[] }[];
  decision?: {
    kind: "approved" | "rejected";
    category?: RejectionCategory; note: string;
    overrideReason?: string;      // approval with open required requests
    by: ActorStamp; at: ISODateTime;
  };
  submittedAt?: ISODateTime; approvedAt?: ISODateTime;
  createdAt: ISODateTime; createdBy: ActorStamp; updatedAt: ISODateTime;
}
// Display status: "awaiting_firm" is derived (status submitted/under_review AND at least one open request).

// ---------- document requests ----------
export type RequestStatus = "open" | "supplied" | "waived" | "withdrawn";
export interface RequestMessage {
  id: string;                     // "m1", "m2" within the request
  by: ActorStamp; at: ISODateTime;
  kind: "raise" | "response" | "reopen" | "waive" | "withdraw" | "comment";
  text: string; files: AttachedFile[];
}
export interface DocumentRequest {
  id: Id; applicationId: Id; firmId: Id; facilityId: Id;
  what: string; why: string; dueDate: ISODate;
  responseType: "file" | "text";
  required: boolean;              // blocks approval while open
  visibleToRoles: FacilityRole[]; // empty = every facility role
  status: RequestStatus;
  raisedBy: ActorStamp;
  thread: RequestMessage[];       // append-only
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

// ---------- priority rule ----------
export interface PriorityRule {
  facilityId: Id; version: number; // version 1 = defaults, created at facility registration
  weights: PriorityWeights;
  perFirmCap: number | null;      // max placements per firm per window; null = no cap
  batching: boolean;              // default true
  note: string;                   // "AstraTest defaults, not SOP" for v1
  createdAt: ISODateTime; createdBy: ActorStamp | null; // null for v1 defaults
}

// ---------- reserved windows ----------
export type WindowStatus = "draft" | "open" | "closed" | "proposed" | "published";
export interface ReservedWindow {
  id: Id; facilityId: Id;
  quarter: string;                // computed: "Q4 FY2026-27"
  days: ISODate[];                // default 3 consecutive days; all in one FY quarter
  dayHours: number;               // range hours per day (1..24)
  closesOn: ISODate;              // last day to request; before days[0]
  status: WindowStatus;
  proposals: AllocationProposal[];// append-only, numbered from 1
  bumps: BumpEntry[];             // append-only across all proposals
  publishedProposalNo?: number; publishedAt?: ISODateTime; publishedBy?: ActorStamp;
  createdAt: ISODateTime; createdBy: ActorStamp; updatedAt: ISODateTime;
}
export interface AllocationProposal {
  no: number;
  ruleVersion: number; asOf: ISODate; // asOf = window.closesOn (deterministic)
  inputs: AllocRequestInput[];        // the factors used, frozen
  excluded: Id[];                     // bumped requests at run time
  bumpSeqAtRun: number;               // highest bump seq included
  result: AllocationResult;
  by: ActorStamp; at: ISODateTime;
}
export interface BumpEntry { seq: number; requestId: Id; action: "bump" | "reinstate"; reason: string; by: ActorStamp; at: ISODateTime }

export interface SlotRequest {
  id: Id; windowId: Id; facilityId: Id;
  applicationId: Id; testId: Id; firmId: Id; productId: Id;
  calibre: string;                // chosen from facility.batching.calibres
  milestone: { claimed: boolean; evidence?: AttachedFile; status: "none" | "pending" | "accepted" | "rejected"; reviewedBy?: ActorStamp; reviewNote?: string };
  createdAt: ISODateTime; createdBy: ActorStamp;
}

// ---------- trial records ----------
export type Outcome = "passed" | "failed" | "not_conducted" | "partial";
export interface EvidenceFile { file: FileRef; kind: string; side: "facility" | "firm"; addedBy: ActorStamp; addedAt: ISODateTime }
export interface Signoff { role: SignoffRole; accountId: Id; name: string; orgId: Id; orgName: string; at: ISODateTime }
export interface TrialRecord {
  id: Id; applicationId: Id; firmId: Id; facilityId: Id; productId: Id; testId: Id;
  slotRequestId?: Id; windowId?: Id;            // set when created from a published placement
  date: ISODate;
  names: { firm: string; facility: string; product: string; test: string }; // frozen at creation; part of the seal
  requiredSignoffs: SignoffRole[];              // copied from the test at creation
  acceptanceCriterion?: string;                 // copied from the test at creation
  files: EvidenceFile[];
  result?: { outcome: Outcome; remarks: string; notConductedReason?: string; enteredBy: ActorStamp; at: ISODateTime };
  signoffs: Signoff[];
  seal?: Seal;
  /** The firm published this sealed record as a public Trial Passport. Absent means private. Not part of the seal. */
  passport?: { publishedAt: ISODateTime; by: ActorStamp };
  verifications: { status: VerifyStatus; at: ISODateTime; by: ActorStamp | null }[]; // append-only
  createdAt: ISODateTime; createdBy: ActorStamp;
}

// ---------- access log and audit ----------
export interface AccessEvent {
  id: Id; at: ISODateTime;
  viewer: ActorStamp;
  viewerKind: "facility_staff" | "platform_admin" | "mod_oversight";
  firmId: Id;                                   // owner of the file
  file: { sha256: string; name: string };
  context: { kind: "application_line" | "document_request" | "trial_record" | "registration_evidence" | "slot_milestone"; id: Id; label: string };
  action: "open" | "download";
}

export type AuditAction = string; // the full list is the keys of AUDIT_TEXT in lib/domain/audit.ts
export interface AuditEntry {
  seq: number;                                  // 1, 2, 3 ... from counter AUD
  at: ISODateTime;
  actor: ActorStamp | null;                     // null only for a backup restored on an empty browser or by an account not in the backup
  action: AuditAction;                          // code, rendered via AUDIT_TEXT
  target: { kind: "account" | "org" | "membership" | "checklist" | "test" | "document" | "product" | "application" | "request" | "rule" | "window" | "slot" | "record" | "backup"; id: Id };
  params: Record<string, string | number>;      // ids, counts, short codes; never another firm's name
  scope: { firmId?: Id; facilityId?: Id; windowId?: Id; applicationId?: Id }; // drives visibility
}

// ---------- the database ----------
export interface Db {               // schemaVersion is stored only in the IndexedDB meta record
  counters: Record<string, number>;
  accounts: Account[];
  orgs: Org[];
  memberships: Membership[];
  checklistLayers: ChecklistLayer[];
  facilityTests: FacilityTest[];
  priorityRules: PriorityRule[];
  firmDocuments: FirmDocument[];
  schemeLinks: SchemeLink[];
  products: Product[];
  applications: Application[];
  docRequests: DocumentRequest[];
  windows: ReservedWindow[];
  slotRequests: SlotRequest[];
  records: TrialRecord[];
  accessLog: AccessEvent[];
  audit: AuditEntry[];
  meta: { createdAt: ISODateTime; instanceId: string /* crypto.randomUUID() at emptyDb */; lastBackupAt?: ISODateTime };
}
