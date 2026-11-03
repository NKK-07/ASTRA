// What the application pages show (docs/plan.md 3.1, 3.2, 3.4, 6.5; M3-01). Pure. CONTRACT STUBS: signatures are final, bodies are
// filled in by the M3 domain lane. Pages call applicationView() for a whole workspace, or the smaller functions for lists.
import type { Blocker, MergedLine, Stage } from "../../core/checklist";
import type { ConditionFacts, ConditionInput } from "../../core/condition";
import type { ActorRef } from "../stamp";
import type { Application, Db, DocumentRequest, Id, LineResponse } from "../types";

/** What a person reads as the status. "awaiting_firm" is derived: submitted/under_review with at least one open request. */
export type DisplayStatus = "draft" | "submitted" | "under_review" | "awaiting_firm" | "approved" | "rejected" | "completed" | "withdrawn";

export type LineStatus = "satisfied" | "waiver_pending" | "waived" | "missing";
export interface LineState {
  line: MergedLine;
  response: LineResponse | undefined;
  status: LineStatus;
  /** Why the line is on the list ("Applies because ..."). */
  reason: string;
  /** True when the firm can no longer change this response (apply-stage line on a submitted application, unless re-opened). */
  frozen: boolean;
  /** A refused skip request re-opened this frozen line. */
  reopened: boolean;
}
export interface SplitApplicationLines {
  /** Lines that apply, in an opened stage, not requests: "Needed now". */
  neededNow: LineState[];
  /** Lines that apply (or may, still unanswered) in stages not yet opened, by stage in stage order. */
  later: { stage: Stage; lines: LineState[] }[];
  /** Lines that do not apply, each with why ("Only for energetic items. You answered No."). */
  notApplicable: { line: MergedLine; reason: string }[];
  /** Lines in an opened stage that depend on an input the firm has not given yet. */
  undecided: LineState[];
}

export interface QuestionPrompt {
  input: ConditionInput;
  /** "Does the item contain energetic material?" or the question text. */
  prompt: string;
  /** null = not answered yet */
  answer: boolean | null;
}

export interface ApplicationView {
  application: Application;
  /** Which side is looking. */
  side: "firm" | "facility";
  firmName: string; facilityName: string; productName: string;
  tests: { id: Id; name: string; family: string }[];
  /** "iDEX" or "Own initiative". */
  schemeLabel: string;
  status: DisplayStatus;
  /** "Platform defaults v1 and Proof Range A v1" (the versions bound at submit, or those that would bind now for a draft). */
  checklistLabel: string;
  facts: ConditionFacts;
  lines: SplitApplicationLines;
  /** Why a draft cannot be submitted yet (empty after submit). */
  blockers: Blocker[];
  /** The yes/no inputs the checklist depends on. */
  questions: QuestionPrompt[];
  requests: { open: DocumentRequest[]; closed: DocumentRequest[] };
}

/** The facts conditions are evaluated against (3.1). Uses isFirstTimeAt for "first trial here". */
export function factsFor(db: Db, app: Application): ConditionFacts { void db; void app; throw new Error("not implemented"); }

/** The status to show; derives "awaiting_firm" from open requests. */
export function displayStatus(db: Db, app: Application): DisplayStatus { void db; void app; throw new Error("not implemented"); }

/** The merged lines of an application: live published layers for a draft; `bound.lines` plus live request lines once submitted. */
export function applicationLines(db: Db, app: Application): MergedLine[] { void db; void app; throw new Error("not implemented"); }

/** Why a draft cannot be submitted, each blocker naming its exact input. Empty when it can. */
export function blockersFor(db: Db, app: Application): Blocker[] { void db; void app; throw new Error("not implemented"); }

/** The lines split into needed now / later / not applicable / undecided. */
export function splitApplicationLines(db: Db, app: Application): SplitApplicationLines { void db; void app; throw new Error("not implemented"); }

/** The whole workspace model, or null when the viewer may not see this application (a facility never sees a draft). */
export function applicationView(db: Db, viewer: ActorRef | null | undefined, applicationId: Id): ApplicationView | null { void db; void viewer; void applicationId; throw new Error("not implemented"); }
