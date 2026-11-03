// Document requests (docs/plan.md 3.5; M3-03). CONTRACT STUBS: signatures are final, bodies are filled in by the M3 domain lane.
// Every action appends a thread message and an audit entry; threads are append-only.
import type { FacilityRole, Id, ISODate } from "../types";
import { assertCan, type Cap } from "../permissions";
import type { Command } from "./types";
import type { AttachInput } from "./application";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stub = (cap: Cap): Command<any, any> => (db, ctx) => { assertCan(db, ctx.actor, cap); throw new Error("not implemented"); };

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
/** Any facility role asks the firm for a document or an answer. Returns the new request id (REQ-0001). */
export const raiseRequest: Command<RaiseRequestInput, { requestId: Id }> = stub("facility.raise_request");

export interface RespondToRequestInput { requestId: Id; text?: string; files?: AttachInput[] }
/** The firm answers an open request with text or files matching its response type; status becomes "supplied". Returns nothing. */
export const respondToRequest: Command<RespondToRequestInput> = stub("firm.respond");

/** The raiser, an operator or an owner sends a supplied request back with a reason; status becomes "open". Returns nothing. */
export const reopenRequest: Command<{ requestId: Id; text: string }> = stub("facility.raise_request");

/** The raiser, an operator or an owner skips an open or supplied request with a reason the firm sees; status "waived". Returns nothing. */
export const waiveRequest: Command<{ requestId: Id; reason: string }> = stub("facility.raise_request");

/** Only the raiser withdraws an open request; status "withdrawn". Returns nothing. */
export const withdrawRequest: Command<{ requestId: Id; text?: string }> = stub("facility.raise_request");
