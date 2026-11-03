// Document requests (docs/plan.md 3.5; M3-03). Any facility role may ask the firm for a file or a written answer; the firm answers
// in the request's thread. Every action appends a thread message and an audit entry, and nothing in a thread is ever edited or removed.
//
// A request is a read-only projection into the checklist (core/checklist.ts, rule 3): it is answered only here, never through
// respondToLine, and the freeze of apply-stage lines after submit does not touch it.
import { istDate, isISODate } from "../../core/dates";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { assertCan, assertFacilityCap, activeRoles } from "../permissions";
import { STD_FACILITY_ROLES } from "../roles";
import { actorStamp } from "../stamp";
import type { Application, Db, DocumentRequest, FacilityRole, Id, ISODate, RequestMessage } from "../types";
import { buildAttachedFiles, facilityApplication, ownApplication, startReview, type AttachInput } from "./application";
import type { Command, Ctx } from "./types";

export const MAX_REQUEST_WHAT = 200;
export const MAX_REQUEST_TEXT = 1000;
const OPEN_APPLICATION: Application["status"][] = ["submitted", "under_review", "approved"];

export interface RaiseRequestInput {
  applicationId: Id; what: string; why: string;
  /** today or later */
  dueDate: ISODate;
  responseType: "file" | "text";
  /** default true: blocks approval while open */
  required?: boolean;
  /** who can open the reply; empty or missing = every facility role */
  visibleToRoles?: FacilityRole[];
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const scopeOf = (r: { firmId: Id; facilityId: Id; applicationId: Id }) => ({ firmId: r.firmId, facilityId: r.facilityId, applicationId: r.applicationId });

function addMessage(req: DocumentRequest, ctx: Ctx, db: Db, kind: RequestMessage["kind"], body: string, files: RequestMessage["files"] = []): void {
  req.thread.push({ id: `m${req.thread.length + 1}`, by: actorStamp(db, ctx.actor!), at: ctx.now, kind, text: body, files });
  req.updatedAt = ctx.now;
}

function audit(db: Db, ctx: Ctx, action: "request.raised" | "request.responded" | "request.reopened" | "request.waived" | "request.withdrawn", req: DocumentRequest): void {
  appendAudit(db, ctx, action, { kind: "request", id: req.id }, { request: req.id, app: req.applicationId }, scopeOf(req));
}

/** Any facility role asks the firm for a document or an answer. Returns the new request id (REQ-0001). */
export const raiseRequest: Command<RaiseRequestInput, { requestId: Id }> = (db, ctx, input) => {
  const app = facilityApplication(db, ctx, input?.applicationId, "facility.raise_request");
  if (!OPEN_APPLICATION.includes(app.status)) throw new DomainError("not_allowed_in_state", "You can ask for documents only on a submitted or approved application.");
  const what = text(input.what);
  if (!what) throw new DomainError("invalid", "Say what you need.");
  if (what.length > MAX_REQUEST_WHAT) throw new DomainError("invalid", `“What you need” can be at most ${MAX_REQUEST_WHAT} characters.`);
  const why = text(input.why);
  if (!why) throw new DomainError("invalid", "Say why you need it. The firm will read this.");
  if (why.length > MAX_REQUEST_TEXT) throw new DomainError("invalid", `The reason can be at most ${MAX_REQUEST_TEXT} characters.`);
  if (typeof input.dueDate !== "string" || !isISODate(input.dueDate)) throw new DomainError("invalid", "Choose a due date.");
  if (input.dueDate < istDate(ctx.now)) throw new DomainError("invalid", "The due date cannot be in the past.");
  if (input.responseType !== "file" && input.responseType !== "text") throw new DomainError("invalid", "Choose whether the firm answers with a file or in writing.");
  if (input.required !== undefined && typeof input.required !== "boolean") throw new DomainError("invalid", "Say whether the request is required.");

  const facility = db.orgs.find((o) => o.id === app.facilityId);
  const custom = facility?.kind === "facility" ? facility.customRoles.map((r) => r.key as string) : [];
  const visibleToRoles: FacilityRole[] = [];
  for (const r of Array.isArray(input.visibleToRoles) ? input.visibleToRoles : []) {
    if (!(STD_FACILITY_ROLES as string[]).includes(r) && !custom.includes(r)) throw new DomainError("invalid", "That role does not exist at this facility.");
    if (!visibleToRoles.includes(r)) visibleToRoles.push(r);
  }

  startReview(db, ctx, app);
  const id = nextId(db, "REQ");
  const req: DocumentRequest = {
    id, applicationId: app.id, firmId: app.firmId, facilityId: app.facilityId,
    what, why, dueDate: input.dueDate, responseType: input.responseType, required: input.required ?? true, visibleToRoles,
    status: "open", raisedBy: actorStamp(db, ctx.actor!), thread: [], createdAt: ctx.now, updatedAt: ctx.now
  };
  addMessage(req, ctx, db, "raise", why);
  db.docRequests.push(req);
  audit(db, ctx, "request.raised", req);
  return { requestId: id };
};

export interface RespondToRequestInput { requestId: Id; text?: string; files?: AttachInput[] }

function ownRequest(db: Db, ctx: Ctx, requestId: unknown): DocumentRequest {
  ownApplication(db, ctx, db.docRequests.find((r) => r.id === requestId)?.applicationId, "firm.respond");
  return db.docRequests.find((r) => r.id === requestId)!;
}

/** The firm answers an open request with text or files matching its response type; status becomes "supplied". Returns nothing. */
export const respondToRequest: Command<RespondToRequestInput> = (db, ctx, input) => {
  const req = ownRequest(db, ctx, input?.requestId);
  const app = db.applications.find((a) => a.id === req.applicationId)!;
  if (!OPEN_APPLICATION.includes(app.status)) throw new DomainError("not_allowed_in_state", "This application is closed.");
  if (req.status !== "open") throw new DomainError("not_allowed_in_state", req.status === "supplied" ? "You already answered this request." : "This request is closed.");
  const body = text(input.text);
  if (body.length > MAX_REQUEST_TEXT * 5) throw new DomainError("invalid", "The reply is too long.");
  const files = buildAttachedFiles(db, ctx, req.firmId, input.files);
  if (req.responseType === "file" && files.length === 0) throw new DomainError("invalid", "Attach the file the facility asked for.");
  if (req.responseType === "text" && !body) throw new DomainError("invalid", "Write your answer.");
  if (files.length > 10) throw new DomainError("invalid", "A reply can have at most 10 files.");

  addMessage(req, ctx, db, "response", body, files);
  req.status = "supplied";
  audit(db, ctx, "request.responded", req);
};

/** The request, for a facility actor: any facility role, own facility only. */
function facilityRequest(db: Db, ctx: Ctx, requestId: unknown): DocumentRequest {
  assertCan(db, ctx.actor, "facility.raise_request");
  const req = db.docRequests.find((r) => r.id === requestId);
  if (!req) throw new DomainError("not_found", "That request does not exist.");
  assertFacilityCap(db, ctx.actor, req.facilityId, "facility.raise_request");
  return req;
}

const isRaiser = (req: DocumentRequest, ctx: Ctx): boolean => req.raisedBy.accountId === ctx.actor!.accountId;
const isOperatorOrOwner = (db: Db, req: DocumentRequest, ctx: Ctx): boolean =>
  activeRoles(db, ctx.actor!.accountId, req.facilityId).some((r) => r === "operator" || r === "facility_owner");

/** The raiser, an operator or an owner sends a supplied request back with a reason; status becomes "open". Returns nothing. */
export const reopenRequest: Command<{ requestId: Id; text: string }> = (db, ctx, input) => {
  const req = facilityRequest(db, ctx, input?.requestId);
  if (!isRaiser(req, ctx) && !isOperatorOrOwner(db, req, ctx)) throw new DomainError("forbidden", "Only the person who asked, an operator or the facility owner can reopen a request.");
  if (req.status !== "supplied") throw new DomainError("not_allowed_in_state", "Only an answered request can be reopened.");
  const body = text(input.text);
  if (!body) throw new DomainError("invalid", "Say what is wrong with the answer, for example “not readable, please resend”.");
  if (body.length > MAX_REQUEST_TEXT) throw new DomainError("invalid", `The reason can be at most ${MAX_REQUEST_TEXT} characters.`);
  addMessage(req, ctx, db, "reopen", body);
  req.status = "open";
  audit(db, ctx, "request.reopened", req);
};

/** The raiser, an operator or an owner skips an open or supplied request with a reason the firm sees; status "waived". Returns nothing. */
export const waiveRequest: Command<{ requestId: Id; reason: string }> = (db, ctx, input) => {
  const req = facilityRequest(db, ctx, input?.requestId);
  if (!isRaiser(req, ctx) && !isOperatorOrOwner(db, req, ctx)) throw new DomainError("forbidden", "Only the person who asked, an operator or the facility owner can skip a request.");
  if (req.status !== "open" && req.status !== "supplied") throw new DomainError("not_allowed_in_state", "This request is already closed.");
  const body = text(input.reason);
  if (!body) throw new DomainError("invalid", "Say why you are skipping this. The firm will read it.");
  if (body.length > MAX_REQUEST_TEXT) throw new DomainError("invalid", `The reason can be at most ${MAX_REQUEST_TEXT} characters.`);
  addMessage(req, ctx, db, "waive", body);
  req.status = "waived";
  audit(db, ctx, "request.waived", req);
};

/** Only the raiser withdraws an open request; status "withdrawn". Returns nothing. */
export const withdrawRequest: Command<{ requestId: Id; text?: string }> = (db, ctx, input) => {
  const req = facilityRequest(db, ctx, input?.requestId);
  if (!isRaiser(req, ctx)) throw new DomainError("forbidden", "Only the person who asked can withdraw a request.");
  if (req.status !== "open") throw new DomainError("not_allowed_in_state", "Only an open request can be withdrawn.");
  const body = text(input.text);
  if (body.length > MAX_REQUEST_TEXT) throw new DomainError("invalid", `The note can be at most ${MAX_REQUEST_TEXT} characters.`);
  addMessage(req, ctx, db, "withdraw", body);
  req.status = "withdrawn";
  audit(db, ctx, "request.withdrawn", req);
};
