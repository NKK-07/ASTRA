// Slot requests and the milestone review (docs/plan.md 3.6, M4-03). A firm with an approved application asks for a slot
// in an open window; the range authority or an operator accepts or rejects a claimed milestone. Nothing here changes a
// published window.
import { istDate } from "../../core/dates";
import { norm } from "../../core/norm";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput } from "../files";
import { nextId } from "../ids";
import { assertFacilityCap, assertOwnFacilityCap, assertOwnFirmCap, facilityOf } from "../permissions";
import { actorStamp } from "../stamp";
import type { AttachedFile, Db, Id, SlotRequest } from "../types";
import type { AttachInput } from "./application";
import type { Command, Ctx } from "./types";

export const PUBLISHED_MESSAGE = "This window is published and cannot change.";
export const DUPLICATE_REQUEST_MESSAGE = "This test already has a request in this window";
export const MAX_REVIEW_NOTE = 500;

export interface RequestSlotInput {
  windowId: Id; applicationId: Id; testId: Id;
  /** One of the facility's calibres. */
  calibre: string;
  /** Present when the firm claims a milestone; the evidence is required. */
  milestone?: { evidence: AttachInput };
}

/** Turns the evidence a form sent into the file stored with the claim: a profile document or a file just stored in this browser. */
function evidenceFile(db: Db, ctx: Ctx, firmId: Id, input: unknown): AttachedFile {
  const by = actorStamp(db, ctx.actor!);
  const a = input as { fromDocId?: unknown; file?: unknown } | null;
  if (a && typeof a.fromDocId === "string") {
    const doc = db.firmDocuments.find((d) => d.id === a.fromDocId && d.firmId === firmId);
    if (!doc) throw new DomainError("not_found", "That document is not on your profile.");
    if (doc.archived) throw new DomainError("not_allowed_in_state", "That document has been archived. Choose a current one or add a file.");
    return {
      file: doc.file, fromDocId: doc.id,
      docMeta: { type: doc.type, title: doc.title, ...(doc.issueDate ? { issueDate: doc.issueDate } : {}), ...(doc.expiryDate ? { expiryDate: doc.expiryDate } : {}) },
      attachedBy: by, attachedAt: ctx.now
    };
  }
  if (a && a.file) return { file: fileRefFromInput(a.file, ctx.actor!.accountId, ctx.now), attachedBy: by, attachedAt: ctx.now };
  throw new DomainError("invalid", "Attach the evidence for the milestone, or do not claim one.");
}

/**
 * A firm asks for one slot: one approved test, one calibre, optionally with a claimed milestone and its evidence. The
 * window must be open and today on or before its closing date. At most one request per application, test and window.
 * Returns the new request id (SLR-0001).
 */
export const requestSlot: Command<RequestSlotInput, { requestId: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.request_slot");
  const win = typeof input?.windowId === "string" ? db.windows.find((w) => w.id === input.windowId) : undefined;
  if (!win) throw new DomainError("not_found", "That window does not exist.");
  const facility = facilityOf(db, win.facilityId);
  if (!facility || facility.facilityKind !== "proof_range" || facility.verification.status !== "verified") {
    throw new DomainError("not_allowed_in_state", "Slots can be requested only at a verified proof range.");
  }
  // A firm that has no approved application at the facility cannot know the window exists.
  if (win.status === "draft") throw new DomainError("not_found", "That window does not exist.");
  if (win.status !== "open") throw new DomainError("not_allowed_in_state", "This window is not open for requests.");
  if (istDate(ctx.now) > win.closesOn) throw new DomainError("not_allowed_in_state", `Requests for this window closed on ${win.closesOn}.`);

  const app = typeof input.applicationId === "string" ? db.applications.find((a) => a.id === input.applicationId && a.firmId === firm.id) : undefined;
  if (!app) throw new DomainError("not_found", "That application does not exist.");
  if (app.status !== "approved") throw new DomainError("not_allowed_in_state", "Only an approved application can ask for a slot.");
  if (app.facilityId !== win.facilityId) throw new DomainError("invalid", "That application is for another facility.");
  if (typeof input.testId !== "string" || !app.testIds.includes(input.testId)) throw new DomainError("invalid", "Choose one of the tests on this application.");
  if (db.slotRequests.some((r) => r.windowId === win.id && r.applicationId === app.id && r.testId === input.testId)) {
    throw new DomainError("conflict", DUPLICATE_REQUEST_MESSAGE);
  }
  const calibre = typeof input.calibre === "string" ? facility.batching.calibres.find((c) => norm(c) === norm(input.calibre)) : undefined;
  if (!calibre) throw new DomainError("invalid", "Choose a calibre from the facility's list.");

  let milestone: SlotRequest["milestone"] = { claimed: false, status: "none" };
  if (input.milestone !== undefined && input.milestone !== null) {
    milestone = { claimed: true, evidence: evidenceFile(db, ctx, firm.id, input.milestone.evidence), status: "pending" };
  }

  const request: SlotRequest = {
    id: nextId(db, "SLR"), windowId: win.id, facilityId: win.facilityId,
    applicationId: app.id, testId: input.testId, firmId: firm.id, productId: app.productId,
    calibre, milestone, createdAt: ctx.now, createdBy: actorStamp(db, ctx.actor!)
  };
  db.slotRequests.push(request);
  win.updatedAt = ctx.now;
  appendAudit(
    db, ctx, "slot.requested", { kind: "slot", id: request.id }, { window: win.id, request: request.id, milestone: milestone.claimed ? "claimed" : "none" },
    { firmId: firm.id, facilityId: win.facilityId, windowId: win.id, applicationId: app.id }
  );
  return { requestId: request.id };
};

export interface ReviewMilestoneInput { requestId: Id; accept: boolean; note?: string }

/**
 * The range authority or an operator of the facility accepts or rejects a claimed milestone. A rejection needs a note the
 * firm can read. Allowed until the window is published; a decision after a proposal makes that proposal out of date.
 */
export const reviewMilestone: Command<ReviewMilestoneInput> = (db, ctx, input) => {
  const req = typeof input?.requestId === "string" ? db.slotRequests.find((r) => r.id === input.requestId) : undefined;
  if (!req) {
    assertOwnFacilityCap(db, ctx.actor, "facility.review_milestone");
    throw new DomainError("not_found", "That slot request does not exist.");
  }
  assertFacilityCap(db, ctx.actor, req.facilityId, "facility.review_milestone");
  const win = db.windows.find((w) => w.id === req.windowId);
  if (!win) throw new DomainError("not_found", "That window does not exist.");
  if (win.status === "published") throw new DomainError("not_allowed_in_state", PUBLISHED_MESSAGE);
  if (typeof input.accept !== "boolean") throw new DomainError("invalid", "Say whether the milestone is accepted or rejected.");
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > MAX_REVIEW_NOTE) throw new DomainError("invalid", `The note can be at most ${MAX_REVIEW_NOTE} characters.`);
  if (!input.accept && !note) throw new DomainError("invalid", "Say why the milestone is rejected. The firm will read it.");
  if (!req.milestone.claimed || req.milestone.status !== "pending") {
    throw new DomainError("not_allowed_in_state", req.milestone.claimed ? "This milestone claim was already reviewed." : "This request does not claim a milestone.");
  }

  req.milestone.status = input.accept ? "accepted" : "rejected";
  req.milestone.reviewedBy = actorStamp(db, ctx.actor!);
  if (note) req.milestone.reviewNote = note;
  win.updatedAt = ctx.now;
  appendAudit(
    db, ctx, "slot.milestone_reviewed", { kind: "slot", id: req.id }, { window: win.id, request: req.id, decision: req.milestone.status },
    { firmId: req.firmId, facilityId: req.facilityId, windowId: win.id, applicationId: req.applicationId }
  );
};
