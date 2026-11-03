// Application commands, draft to decision (docs/plan.md 3.4; M3-01 and M3-02). CONTRACT STUBS: signatures are final, bodies are
// filled in by the M3 domain lane. Firm commands act for the firm the person is signed in to (no firm id is taken);
// facility commands act for the facility that owns the application.
import type { Stage } from "../../core/checklist";
import type { FileInput } from "../files";
import { assertCan, type Cap } from "../permissions";
import type { Id, RejectionCategory } from "../types";
import type { Command } from "./types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stub = (cap: Cap): Command<any, any> => (db, ctx) => { assertCan(db, ctx.actor, cap); throw new Error("not implemented"); };

/** A file for a line or a request reply: either a document already on the firm's profile, or a file just stored in this browser. */
export type AttachInput = { fromDocId: Id } | { file: FileInput };

export interface CreateDraftInput {
  facilityId: Id; productId: Id; testIds: Id[];
  /** null = own initiative */
  schemeLinkId: Id | null;
  /** null = not stated yet (the checklist then asks for it) */
  energeticItem: boolean | null;
}
/** Starts a draft for the signed-in firm. Returns the new application id (APP-0001). */
export const createDraft: Command<CreateDraftInput, { applicationId: Id }> = stub("firm.apply");

export interface UpdateDraftInput {
  applicationId: Id;
  productId?: Id; testIds?: Id[]; schemeLinkId?: Id | null; energeticItem?: boolean | null;
  /** Answers to checklist questions, key `${layerId}:${questionKey}`; merged into the existing answers. */
  answers?: Record<string, boolean>;
}
/** Changes the choices of a draft (product, tests, scheme, energetic yes/no, checklist answers). Returns nothing. */
export const updateDraft: Command<UpdateDraftInput> = stub("firm.apply");

/** Deletes a draft; its id is never reused. Returns nothing. */
export const deleteDraft: Command<{ applicationId: Id }> = stub("firm.apply");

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
/** Records the firm's response to one checklist line. Refused for apply-stage lines after submit and for request lines. Returns nothing. */
export const respondToLine: Command<RespondToLineInput> = stub("firm.apply");

/** Asks the facility to let the firm skip a "required unless you agree" line. Returns nothing. */
export const requestWaiver: Command<{ applicationId: Id; mergedKey: string; reason: string }> = stub("firm.apply");

/** Freezes the checklist and snapshots, moves the draft to "submitted". Refused with the blockers' words, or while the firm is unverified. Returns nothing. */
export const submitApplication: Command<{ applicationId: Id }> = stub("firm.apply");

// ---------- decisions (M3-02) ----------

export interface DecideWaiverInput { applicationId: Id; mergedKey: string; accepted: boolean; note: string }
/** Accepts or refuses a skip request. A refusal on a submitted application re-opens that one line for the firm. Returns nothing. */
export const decideWaiver: Command<DecideWaiverInput> = stub("facility.decide");

/** Opens a later stage (after_approval, before_trial, after_trial) early. Returns nothing. */
export const openStage: Command<{ applicationId: Id; stage: Stage }> = stub("facility.decide");

export interface ApproveApplicationInput { applicationId: Id; note?: string; overrideReason?: string }
/** Approves; opens after_approval and before_trial; needs `overrideReason` when a required request is open. Returns nothing. */
export const approveApplication: Command<ApproveApplicationInput> = stub("facility.decide");

export interface RejectApplicationInput { applicationId: Id; category: RejectionCategory; note: string }
/** Rejects with a category and a note of at least 10 characters. Returns nothing. */
export const rejectApplication: Command<RejectApplicationInput> = stub("facility.decide");
