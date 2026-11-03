// Application commands, draft to decision (docs/plan.md 3.4; M3-01 and M3-02).
// Firm commands act for the firm the person is signed in to (no firm id is taken, and another firm's application is "not found");
// facility commands act for the facility that owns the application, and a draft does not exist for a facility at all (tier 0).
//
// Audit scope: while an application is a draft, its entries carry only `firmId` (3.4); submitApplication writes the first entry
// that carries `facilityId`.
import { STAGE_ORDER, type MergedLine, type Stage } from "../../core/checklist";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput, type FileInput } from "../files";
import { nextId } from "../ids";
import { assertCan, assertFacilityCap, assertOwnFirmCap, facilityOf, firmOf } from "../permissions";
import { actorStamp, type ActorRef } from "../stamp";
import type {
  Application, AttachedFile, Db, FirmDocType, FirmOrg, Id, LineResponse, RejectionCategory
} from "../types";
import { applicationLines, blockersFor, factsFor } from "../views/application";
import { publishedVersions } from "../views/checklist";
import type { Command, Ctx } from "./types";

/** A file for a line or a request reply: either a document already on the firm's profile, or a file just stored in this browser. */
export type AttachInput = { fromDocId: Id } | { file: FileInput };

export const PENDING_FIRM_SUBMIT_MESSAGE = "Your firm is awaiting verification. You can prepare drafts but not submit.";
export const MAX_FILES_PER_LINE = 10;
export const MAX_LINE_TEXT = 5000;
export const MAX_REASON = 500;
export const REJECTION_CATEGORIES: RejectionCategory[] = ["outside_capability", "incomplete", "safety", "eligibility", "other"];
const RECOGNITION_TYPES: FirmDocType[] = ["dpiit", "udyam", "iso9001", "dgqa_vendor", "dgaqa_vendor", "drdo_partner", "peso_licence"];
/** Statuses in which an application is live for the facility and the firm. */
const LIVE: Application["status"][] = ["submitted", "under_review", "approved"];

// ---------- shared helpers (also used by commands/requests.ts) ----------

const notFound = () => new DomainError("not_found", "That application does not exist.");

/** The firm's own application. Checks the capability first, then ownership. */
export function ownApplication(db: Db, ctx: Ctx, applicationId: unknown, cap: "firm.apply" | "firm.respond" = "firm.apply"): { firm: FirmOrg; app: Application } {
  const firm = assertOwnFirmCap(db, ctx.actor, cap);
  const app = db.applications.find((a) => a.id === applicationId && a.firmId === firm.id);
  if (!app) throw notFound();
  return { firm, app };
}

/**
 * An application as its facility's staff reach it: the capability first, then that the application exists for them (a draft does
 * not), then that it is their facility.
 */
export function facilityApplication(db: Db, ctx: Ctx, applicationId: unknown, cap: "facility.decide" | "facility.raise_request"): Application {
  assertCan(db, ctx.actor, cap);
  const app = db.applications.find((a) => a.id === applicationId);
  if (!app) throw notFound();
  // Ownership before the draft check: staff of another facility must not be able to tell a draft from a submitted application.
  assertFacilityCap(db, ctx.actor, app.facilityId, cap);
  if (app.status === "draft") throw notFound();
  return app;
}

/** A member of the applicant firm may not decide on its application (3.8). */
export function assertNotFirmMember(db: Db, actor: ActorRef | null, app: Application): void {
  if (db.memberships.some((m) => m.accountId === actor!.accountId && m.orgId === app.firmId)) {
    const name = firmOf(db, app.firmId)?.name ?? "the applicant firm";
    throw new DomainError("forbidden", `You are also a member of ${name}, so another person must decide.`);
  }
}

/** The first reviewer action moves a submitted application to under review. */
export function startReview(db: Db, ctx: Ctx, app: Application): void {
  if (app.status !== "submitted") return;
  app.status = "under_review";
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.review_started", { kind: "application", id: app.id }, { app: app.id }, { firmId: app.firmId, facilityId: app.facilityId, applicationId: app.id });
}

const scopeOf = (app: Application) => ({ firmId: app.firmId, facilityId: app.facilityId, applicationId: app.id });
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Turns what a form sent into files stored on the application: profile documents (snapshotted) or newly stored files. */
export function buildAttachedFiles(db: Db, ctx: Ctx, firmId: Id, inputs: unknown): AttachedFile[] {
  if (inputs === undefined) return [];
  if (!Array.isArray(inputs)) throw new DomainError("invalid", "Files must be a list.");
  const by = actorStamp(db, ctx.actor!);
  return inputs.map((raw): AttachedFile => {
    const i = raw as Partial<{ fromDocId: Id; file: FileInput }> | null;
    if (i && typeof i === "object" && typeof i.fromDocId === "string") {
      const doc = db.firmDocuments.find((d) => d.id === i.fromDocId && d.firmId === firmId);
      if (!doc) throw new DomainError("not_found", "That document is not on your profile.");
      if (doc.archived) throw new DomainError("not_allowed_in_state", `“${doc.title}” was archived. Choose its replacement.`);
      return {
        file: doc.file, fromDocId: doc.id,
        docMeta: { type: doc.type, title: doc.title, ...(doc.issueDate ? { issueDate: doc.issueDate } : {}), ...(doc.expiryDate ? { expiryDate: doc.expiryDate } : {}) },
        attachedBy: by, attachedAt: ctx.now
      };
    }
    return { file: fileRefFromInput(i?.file, ctx.actor!.accountId, ctx.now), attachedBy: by, attachedAt: ctx.now };
  });
}

// ---------- createDraft / updateDraft / deleteDraft ----------

export interface CreateDraftInput {
  facilityId: Id; productId: Id; testIds: Id[];
  /** null = own initiative */
  schemeLinkId: Id | null;
  /** null = not stated yet (the checklist then asks for it); left out = the product's own default answer */
  energeticItem?: boolean | null;
}

function checkEnergetic(v: unknown): boolean | null {
  if (v !== null && typeof v !== "boolean") throw new DomainError("invalid", "Say whether the item contains energetic material, or leave it as not stated.");
  return v;
}

function checkTests(db: Db, facilityId: Id, testIds: unknown): Id[] {
  if (!Array.isArray(testIds) || testIds.length === 0) throw new DomainError("invalid", "Choose at least one test.");
  const out: Id[] = [];
  for (const id of testIds) {
    const t = db.facilityTests.find((x) => x.id === id && x.facilityId === facilityId);
    if (!t) throw new DomainError("not_found", "That test does not exist at this facility.");
    if (!t.active) throw new DomainError("not_allowed_in_state", `“${t.name}” is no longer offered. Choose another test.`);
    if (!out.includes(t.id)) out.push(t.id);
  }
  return out;
}

function checkScheme(db: Db, firmId: Id, id: unknown): Id | null {
  if (id === null || id === undefined) return null;
  const link = db.schemeLinks.find((l) => l.id === id && l.firmId === firmId);
  if (!link) throw new DomainError("not_found", "That scheme link does not exist.");
  return link.id;
}

function checkProduct(db: Db, firmId: Id, id: unknown) {
  const p = db.products.find((x) => x.id === id && x.firmId === firmId);
  if (!p) throw new DomainError("not_found", "That product does not exist.");
  if (p.archived) throw new DomainError("not_allowed_in_state", `“${p.name}” is archived. Choose another product.`);
  return p;
}

/** Starts a draft for the signed-in firm. Returns the new application id (APP-0001). */
export const createDraft: Command<CreateDraftInput, { applicationId: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.apply");
  const facility = facilityOf(db, input?.facilityId as Id);
  if (!facility || facility.verification.status !== "verified" || !db.facilityTests.some((t) => t.facilityId === facility.id && t.active)) {
    throw new DomainError("not_found", "That facility is not accepting applications.");
  }
  const product = checkProduct(db, firm.id, input.productId);
  const testIds = checkTests(db, facility.id, input.testIds);
  const schemeLinkId = checkScheme(db, firm.id, input.schemeLinkId);
  const energeticItem = input.energeticItem === undefined ? product.energetic : checkEnergetic(input.energeticItem);

  const id = nextId(db, "APP");
  db.applications.push({
    id, firmId: firm.id, facilityId: facility.id, productId: product.id, testIds, schemeLinkId,
    answers: { energeticItem, custom: {} }, status: "draft", openedStages: ["apply"], responses: {},
    createdAt: ctx.now, createdBy: actorStamp(db, ctx.actor!), updatedAt: ctx.now
  });
  appendAudit(db, ctx, "application.drafted", { kind: "application", id }, { app: id }, { firmId: firm.id });
  return { applicationId: id };
};

export interface UpdateDraftInput {
  applicationId: Id;
  productId?: Id; testIds?: Id[]; schemeLinkId?: Id | null; energeticItem?: boolean | null;
  /** Answers to checklist questions, key `${layerId}:${questionKey}`; merged into the existing answers. */
  answers?: Record<string, boolean>;
}

function draftOf(db: Db, ctx: Ctx, applicationId: unknown): { firm: FirmOrg; app: Application } {
  const r = ownApplication(db, ctx, applicationId);
  if (r.app.status !== "draft") throw new DomainError("not_allowed_in_state", "Only a draft can be changed.");
  return r;
}

/** Changes the choices of a draft (product, tests, scheme, energetic yes/no, checklist answers). Returns nothing. */
export const updateDraft: Command<UpdateDraftInput> = (db, ctx, input) => {
  const { firm, app } = draftOf(db, ctx, input?.applicationId);
  if (input.productId !== undefined) app.productId = checkProduct(db, firm.id, input.productId).id;
  if (input.testIds !== undefined) app.testIds = checkTests(db, app.facilityId, input.testIds);
  if (input.schemeLinkId !== undefined) app.schemeLinkId = checkScheme(db, firm.id, input.schemeLinkId);
  if (input.energeticItem !== undefined) app.answers.energeticItem = checkEnergetic(input.energeticItem);
  if (input.answers !== undefined) {
    if (!input.answers || typeof input.answers !== "object" || Array.isArray(input.answers)) throw new DomainError("invalid", "Answers must be yes or no.");
    for (const [k, v] of Object.entries(input.answers)) {
      if (typeof v !== "boolean" || k.length > 80) throw new DomainError("invalid", "Answers must be yes or no.");
      app.answers.custom[k] = v;
    }
  }
  app.updatedAt = ctx.now;
};

/** Deletes a draft; its id is never reused. Returns nothing. */
export const deleteDraft: Command<{ applicationId: Id }> = (db, ctx, input) => {
  const { firm, app } = ownApplication(db, ctx, input?.applicationId);
  if (app.status !== "draft") throw new DomainError("not_allowed_in_state", "Only a draft can be deleted.");
  db.applications.splice(db.applications.indexOf(app), 1);
  appendAudit(db, ctx, "application.deleted", { kind: "application", id: app.id }, { app: app.id }, { firmId: firm.id });
};

// ---------- respondToLine / requestWaiver ----------

export interface RespondToLineInput {
  applicationId: Id; mergedKey: string;
  /** For a written answer. An empty string clears it. */
  text?: string;
  /** true accepts the declaration, false withdraws the acceptance. */
  declaration?: boolean;
  addFiles?: AttachInput[];
  /** sha256 of attached files to remove (drafts only; a submitted application's files cannot be removed). */
  removeFiles?: string[];
}

function findLine(db: Db, app: Application, mergedKey: unknown): MergedLine {
  const line = applicationLines(db, app).find((l) => l.mergedKey === mergedKey);
  if (!line) throw new DomainError("not_found", "That line is not on this application's checklist.");
  return line;
}

/** Records the firm's response to one checklist line. Refused for apply-stage lines after submit and for request lines. Returns nothing. */
export const respondToLine: Command<RespondToLineInput> = (db, ctx, input) => {
  const { firm, app } = ownApplication(db, ctx, input?.applicationId);
  if (app.status !== "draft" && !LIVE.includes(app.status)) throw new DomainError("not_allowed_in_state", "This application is closed.");
  if (typeof input.mergedKey === "string" && input.mergedKey.startsWith("request:")) {
    throw new DomainError("not_allowed_in_state", "Answer a request from the facility in its own thread.");
  }
  const line = findLine(db, app, input.mergedKey);
  if (line.applies === false) throw new DomainError("not_allowed_in_state", "That line does not apply to your application.");
  if (!app.openedStages.includes(line.stage)) throw new DomainError("not_allowed_in_state", "That line opens later.");
  const existing = app.responses[line.mergedKey];
  if (app.status !== "draft" && line.stage === "apply" && !existing?.reopenedAt) {
    throw new DomainError("not_allowed_in_state", "This part was fixed when you submitted. If the facility needs more, it will ask in a request.");
  }

  const addsFiles = Array.isArray(input.addFiles) && input.addFiles.length > 0;
  const removes = Array.isArray(input.removeFiles) && input.removeFiles.length > 0;
  if ((addsFiles || removes) && line.type !== "file" && line.type !== "payment") throw new DomainError("invalid", "This line does not take files.");
  if (input.text !== undefined && line.type !== "text") throw new DomainError("invalid", "This line does not take a written answer.");
  if (input.declaration !== undefined && line.type !== "declaration") throw new DomainError("invalid", "This line is not a declaration.");
  if (removes && app.status !== "draft") throw new DomainError("not_allowed_in_state", "Files cannot be removed after you submit.");

  const response: LineResponse = existing ? { ...existing, files: [...existing.files] } : { mergedKey: line.mergedKey, files: [], updatedAt: ctx.now };
  if (removes) {
    const gone = new Set(input.removeFiles);
    response.files = response.files.filter((f) => !gone.has(f.file.sha256));
  }
  if (addsFiles) {
    for (const f of buildAttachedFiles(db, ctx, firm.id, input.addFiles)) {
      if (!response.files.some((x) => x.file.sha256 === f.file.sha256)) response.files.push(f);
    }
    if (response.files.length > MAX_FILES_PER_LINE) throw new DomainError("invalid", `A line can have at most ${MAX_FILES_PER_LINE} files.`);
  }
  if (input.text !== undefined) {
    const t = typeof input.text === "string" ? input.text.trim() : "";
    if (t.length > MAX_LINE_TEXT) throw new DomainError("invalid", `The answer can be at most ${MAX_LINE_TEXT} characters.`);
    if (t) response.text = t; else delete response.text;
  }
  if (input.declaration !== undefined) {
    if (input.declaration) response.declaration = { by: actorStamp(db, ctx.actor!), at: ctx.now };
    else delete response.declaration;
  }
  response.updatedAt = ctx.now;
  app.responses[line.mergedKey] = response;
  app.updatedAt = ctx.now;
};

/** Asks the facility to let the firm skip a "required unless you agree" line. Returns nothing. */
export const requestWaiver: Command<{ applicationId: Id; mergedKey: string; reason: string }> = (db, ctx, input) => {
  const { app } = ownApplication(db, ctx, input?.applicationId);
  if (app.status !== "draft") throw new DomainError("not_allowed_in_state", "Skip requests can only be made while you are preparing the application.");
  const line = findLine(db, app, input.mergedKey);
  if (line.source === "request") throw new DomainError("not_allowed_in_state", "A request from the facility cannot be skipped by you.");
  if (line.effectiveRequirement !== "waivable") throw new DomainError("not_allowed_in_state", line.effectiveRequirement === "required" ? "This line is required and cannot be skipped." : "This line is optional, so there is nothing to skip.");
  if (line.applies === false) throw new DomainError("not_allowed_in_state", "That line does not apply to your application.");
  const reason = text(input.reason);
  if (reason.length < 5) throw new DomainError("invalid", "Say why you ask to skip this (at least 5 characters).");
  if (reason.length > MAX_REASON) throw new DomainError("invalid", `The reason can be at most ${MAX_REASON} characters.`);

  const existing = app.responses[line.mergedKey];
  app.responses[line.mergedKey] = { ...(existing ?? { mergedKey: line.mergedKey, files: [] }), waiver: { reason, requestedAt: ctx.now }, updatedAt: ctx.now };
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.waiver_requested", { kind: "application", id: app.id }, { app: app.id, line: line.name }, { firmId: app.firmId });
};

// ---------- submitApplication ----------

/** The blockers in the words of the submit bar: “2 items are still needed: Trial plan, Sanction letter.” */
function blockerMessage(db: Db, app: Application): string | null {
  const blockers = blockersFor(db, app);
  if (blockers.length === 0) return null;
  const lines = applicationLines(db, app);
  const names = blockers.map((b) => lines.find((l) => l.mergedKey === b.mergedKey)?.name ?? b.mergedKey);
  const n = blockers.length;
  return `${n} ${n === 1 ? "item is" : "items are"} still needed: ${names.join(", ")}.`;
}

/** Freezes the checklist and snapshots, moves the draft to "submitted". Refused with the blockers' words, or while the firm is unverified. Returns nothing. */
export const submitApplication: Command<{ applicationId: Id }> = (db, ctx, input) => {
  const { firm, app } = ownApplication(db, ctx, input?.applicationId);
  if (app.status !== "draft") throw new DomainError("not_allowed_in_state", "This application was already submitted.");
  if (firm.verification.status !== "verified") throw new DomainError("not_allowed_in_state", PENDING_FIRM_SUBMIT_MESSAGE);
  const facility = facilityOf(db, app.facilityId);
  if (!facility || facility.verification.status !== "verified") throw new DomainError("not_allowed_in_state", "This facility is not accepting applications.");
  const tests = checkTests(db, app.facilityId, app.testIds).map((id) => db.facilityTests.find((t) => t.id === id)!);
  const product = db.products.find((p) => p.id === app.productId && p.firmId === firm.id);
  if (!product) throw new DomainError("not_found", "That product does not exist.");
  const message = blockerMessage(db, app);
  if (message) throw new DomainError("invalid", message);

  const facts = factsFor(db, app);
  const lines = applicationLines(db, app);
  const versions = publishedVersions(db, app.facilityId);
  const link = app.schemeLinkId ? db.schemeLinks.find((l) => l.id === app.schemeLinkId) : undefined;
  const verified = [...firm.verification.history].reverse().find((e) => e.kind === "verified" || e.kind === "bootstrapped");

  app.bound = {
    boundAt: ctx.now, versions: { platform: versions.platform, owner: 0, facility: versions.facility },
    facts: JSON.parse(JSON.stringify(facts)), lines: JSON.parse(JSON.stringify(lines))
  };
  app.firmSnapshot = {
    name: firm.name, firmType: firm.firmType, address: { ...firm.address }, pan: firm.pan,
    ...(firm.cin ? { cin: firm.cin } : {}), ...(firm.gst ? { gst: firm.gst } : {}),
    signatory: { ...firm.signatory }, verifiedNote: verified?.note ?? "",
    recognitions: db.firmDocuments.filter((d) => d.firmId === firm.id && !d.archived && RECOGNITION_TYPES.includes(d.type)).map((d) => ({
      type: d.type, title: d.title, ...(d.number ? { number: d.number } : {}), ...(d.issuer ? { issuer: d.issuer } : {}),
      ...(d.issueDate ? { issueDate: d.issueDate } : {}), ...(d.expiryDate ? { expiryDate: d.expiryDate } : {})
    }))
  };
  app.productSnapshot = { name: product.name, category: product.category, description: product.description, specs: product.specs };
  app.schemeSnapshot = link ? { scheme: link.scheme, reference: link.reference, ...(link.endDate ? { endDate: link.endDate } : {}) } : null;
  app.testSnapshot = tests.map((t) => ({ id: t.id, name: t.name, family: t.family, standards: [...t.standards] }));
  app.status = "submitted";
  app.submittedAt = ctx.now;
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.submitted", { kind: "application", id: app.id }, { app: app.id }, scopeOf(app));
};

// ---------- decisions (M3-02) ----------

export interface DecideWaiverInput { applicationId: Id; mergedKey: string; accepted: boolean; note: string }

/** Accepts or refuses a skip request. A refusal on a submitted application re-opens that one line for the firm. Returns nothing. */
export const decideWaiver: Command<DecideWaiverInput> = (db, ctx, input) => {
  const app = facilityApplication(db, ctx, input?.applicationId, "facility.decide");
  assertNotFirmMember(db, ctx.actor, app);
  if (!LIVE.includes(app.status)) throw new DomainError("not_allowed_in_state", "This application is closed.");
  const response = app.responses[input.mergedKey as string];
  if (!response?.waiver) throw new DomainError("not_found", "There is no skip request on that line.");
  if (response.waiver.decision) throw new DomainError("not_allowed_in_state", "That skip request was already decided.");
  if (typeof input.accepted !== "boolean") throw new DomainError("invalid", "Say whether the skip request is agreed or refused.");
  const note = text(input.note);
  if (!note) throw new DomainError("invalid", input.accepted ? "Add a note for the firm." : "Say why, so the firm knows what to provide.");
  if (note.length > MAX_REASON) throw new DomainError("invalid", `The note can be at most ${MAX_REASON} characters.`);

  startReview(db, ctx, app);
  response.waiver.decision = { accepted: input.accepted, note, by: actorStamp(db, ctx.actor!), at: ctx.now };
  if (!input.accepted) response.reopenedAt = ctx.now;
  response.updatedAt = ctx.now;
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.waiver_decided", { kind: "application", id: app.id }, { app: app.id, decision: input.accepted ? "agreed" : "refused" }, scopeOf(app));
};

const STAGE_WORDS: Record<Stage, string> = { apply: "When they apply", after_approval: "After approval", before_trial: "Before the trial", after_trial: "After the trial" };

/** Opens a later stage (after_approval, before_trial, after_trial) early. Returns nothing. */
export const openStage: Command<{ applicationId: Id; stage: Stage }> = (db, ctx, input) => {
  const app = facilityApplication(db, ctx, input?.applicationId, "facility.decide");
  if (!LIVE.includes(app.status)) throw new DomainError("not_allowed_in_state", "This application is closed.");
  if (!STAGE_ORDER.includes(input.stage)) throw new DomainError("invalid", "Choose a stage to open.");
  if (app.openedStages.includes(input.stage)) throw new DomainError("conflict", "That stage is already open.");
  startReview(db, ctx, app);
  app.openedStages = STAGE_ORDER.filter((s) => s === input.stage || app.openedStages.includes(s));
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.stage_opened", { kind: "application", id: app.id }, { app: app.id, stage: STAGE_WORDS[input.stage] }, scopeOf(app));
};

export interface ApproveApplicationInput { applicationId: Id; note?: string; overrideReason?: string }

/** Approves; opens after_approval and before_trial; needs `overrideReason` when a required request is open. Returns nothing. */
export const approveApplication: Command<ApproveApplicationInput> = (db, ctx, input) => {
  const app = facilityApplication(db, ctx, input?.applicationId, "facility.decide");
  assertNotFirmMember(db, ctx.actor, app);
  if (app.status !== "submitted" && app.status !== "under_review") throw new DomainError("not_allowed_in_state", "Only a submitted application can be approved.");
  const note = text(input.note);
  if (note.length > MAX_REASON) throw new DomainError("invalid", `The note can be at most ${MAX_REASON} characters.`);
  const open = db.docRequests.filter((r) => r.applicationId === app.id && r.required && r.status === "open").length;
  const overrideReason = text(input.overrideReason);
  if (open > 0 && !overrideReason) {
    throw new DomainError("not_allowed_in_state", `${open} required ${open === 1 ? "request is" : "requests are"} still open. Approve anyway? Give a reason.`);
  }
  if (overrideReason.length > MAX_REASON) throw new DomainError("invalid", `The reason can be at most ${MAX_REASON} characters.`);

  startReview(db, ctx, app);
  app.status = "approved";
  app.approvedAt = ctx.now;
  app.decision = { kind: "approved", note, ...(open > 0 ? { overrideReason } : {}), by: actorStamp(db, ctx.actor!), at: ctx.now };
  app.openedStages = STAGE_ORDER.filter((s) => s === "after_approval" || s === "before_trial" || app.openedStages.includes(s));
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.approved", { kind: "application", id: app.id }, { app: app.id }, scopeOf(app));
};

export interface RejectApplicationInput { applicationId: Id; category: RejectionCategory; note: string }

/** Rejects with a category and a note of at least 10 characters. Returns nothing. */
export const rejectApplication: Command<RejectApplicationInput> = (db, ctx, input) => {
  const app = facilityApplication(db, ctx, input?.applicationId, "facility.decide");
  assertNotFirmMember(db, ctx.actor, app);
  if (app.status !== "submitted" && app.status !== "under_review") throw new DomainError("not_allowed_in_state", "Only a submitted application can be rejected.");
  if (!REJECTION_CATEGORIES.includes(input.category)) throw new DomainError("invalid", "Choose a reason category.");
  const note = text(input.note);
  if (note.length < 10) throw new DomainError("invalid", "Explain the reason in at least 10 characters. The firm will read it.");
  if (note.length > MAX_REASON * 2) throw new DomainError("invalid", `The note can be at most ${MAX_REASON * 2} characters.`);

  startReview(db, ctx, app);
  app.status = "rejected";
  app.decision = { kind: "rejected", category: input.category, note, by: actorStamp(db, ctx.actor!), at: ctx.now };
  app.updatedAt = ctx.now;
  appendAudit(db, ctx, "application.rejected", { kind: "application", id: app.id }, { app: app.id }, scopeOf(app));
};

