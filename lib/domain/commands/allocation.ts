// Running, correcting and publishing a window's allocation (docs/plan.md 3.6, M4-04). The range authority closes the
// window, runs the allocation, may bump and reinstate single requests with a reason, runs it again, then publishes.
// Runs, bumps and reinstatements are only ever appended. After publish nothing here, or anywhere, changes the window.
// Window-level audit entries carry only facilityId and windowId and only counts or ids in their params, never names.
import { allocate, type AllocRequestInput } from "../../core/scheduler";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { assertFacilityCap, assertOwnFacilityCap } from "../permissions";
import { actorStamp } from "../stamp";
import type { Db, Id, ReservedWindow } from "../types";
import { allocInputs, bumpedIds, canonical, highestBumpSeq, isBumped, outOfDateMessage, proposalState, ruleInput } from "../views/allocation";
import { ruleInForce } from "../views/rule";
import type { Command, Ctx } from "./types";

export const INPUTS_CHANGED_MESSAGE = "Inputs changed since the allocation ran. Run it again.";
export const MIN_BUMP_REASON = 5;
export const MAX_BUMP_REASON = 300;
const PUBLISHED = "This window is published and cannot change.";

/** The window, for someone who may manage this facility's windows. A foreign actor learns nothing about whether it exists. */
function windowFor(db: Db, ctx: Ctx, windowId: unknown): ReservedWindow {
  const win = typeof windowId === "string" ? db.windows.find((w) => w.id === windowId) : undefined;
  if (!win) {
    assertOwnFacilityCap(db, ctx.actor, "facility.manage_windows");
    throw new DomainError("not_found", "That window does not exist.");
  }
  assertFacilityCap(db, ctx.actor, win.facilityId, "facility.manage_windows");
  return win;
}

export interface AddProposalInput {
  windowId: Id;
  /** What the browser computed from allocInputs; the command checks it against the stored data. */
  inputs: AllocRequestInput[];
  /** The bumped requests the browser excluded. */
  excluded: Id[];
}

/**
 * Stores one allocation run. The command recomputes the inputs and the bumped set from the stored data and refuses when
 * either differs from what was posted (for example a milestone accepted in another tab); the schedule it stores is the one
 * it computes itself, so the stored result always matches the stored inputs. Returns the run number.
 */
export const addProposal: Command<AddProposalInput, { proposalNo: number }> = (db, ctx, input) => {
  const win = windowFor(db, ctx, input?.windowId);
  if (win.status === "published") throw new DomainError("not_allowed_in_state", PUBLISHED);
  if (win.status !== "closed" && win.status !== "proposed") throw new DomainError("not_allowed_in_state", "Close the window to requests before running the allocation.");
  if (!Array.isArray(input.inputs) || !Array.isArray(input.excluded)) throw new DomainError("invalid", "The allocation inputs are missing. Run it again.");

  const inputs = allocInputs(db, win);
  const excluded = bumpedIds(win);
  if (canonical(inputs) !== canonical(input.inputs) || canonical([...input.excluded].sort()) !== canonical(excluded)) {
    throw new DomainError("conflict", INPUTS_CHANGED_MESSAGE);
  }
  const rule = ruleInForce(db, win.facilityId);
  if (!rule) throw new DomainError("not_allowed_in_state", "This facility has no priority rule.");

  const no = win.proposals.length + 1;
  const asOf = win.closesOn;
  win.proposals.push({
    no, ruleVersion: rule.version, asOf, inputs, excluded, bumpSeqAtRun: highestBumpSeq(win),
    result: allocate(win, inputs, ruleInput(rule), asOf, excluded), by: actorStamp(db, ctx.actor!), at: ctx.now
  });
  win.status = "proposed";
  win.updatedAt = ctx.now;
  appendAudit(
    db, ctx, "allocation.proposed", { kind: "window", id: win.id }, { window: win.id, proposal: no, requests: inputs.length, bumped: excluded.length },
    { facilityId: win.facilityId, windowId: win.id }
  );
  return { proposalNo: no };
};

function bumpChange(action: "bump" | "reinstate"): Command<{ requestId: Id; reason: string }> {
  return (db, ctx, input) => {
    const req = typeof input?.requestId === "string" ? db.slotRequests.find((r) => r.id === input.requestId) : undefined;
    if (!req) {
      assertOwnFacilityCap(db, ctx.actor, "facility.manage_windows");
      throw new DomainError("not_found", "That slot request does not exist.");
    }
    assertFacilityCap(db, ctx.actor, req.facilityId, "facility.manage_windows");
    const win = db.windows.find((w) => w.id === req.windowId);
    if (!win) throw new DomainError("not_found", "That window does not exist.");
    if (win.status === "published") throw new DomainError("not_allowed_in_state", PUBLISHED);
    if (win.status !== "proposed") throw new DomainError("not_allowed_in_state", `Run the allocation before you ${action === "bump" ? "bump" : "reinstate"} a request.`);
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (reason.length < MIN_BUMP_REASON) throw new DomainError("invalid", `Give a reason of at least ${MIN_BUMP_REASON} characters.`);
    if (reason.length > MAX_BUMP_REASON) throw new DomainError("invalid", `The reason can be at most ${MAX_BUMP_REASON} characters.`);
    const bumped = isBumped(win, req.id);
    if (action === "bump" && bumped) throw new DomainError("conflict", "This request is already bumped.");
    if (action === "reinstate" && !bumped) throw new DomainError("conflict", "This request is not bumped.");

    const seq = highestBumpSeq(win) + 1;
    win.bumps.push({ seq, requestId: req.id, action, reason, by: actorStamp(db, ctx.actor!), at: ctx.now });
    win.updatedAt = ctx.now;
    // Carries the request's firm and the facility (4.4); the params hold only ids and a count.
    appendAudit(
      db, ctx, action === "bump" ? "allocation.bumped" : "allocation.reinstated", { kind: "slot", id: req.id }, { window: win.id, request: req.id, seq },
      { firmId: req.firmId, facilityId: req.facilityId, windowId: win.id, applicationId: req.applicationId }
    );
  };
}

/** Takes one request out of the next run, with a reason of at least 5 characters. The entry stays in the history. */
export const bump: Command<{ requestId: Id; reason: string }> = bumpChange("bump");

/** Puts a bumped request back into the next run, with a reason. A later entry; the bump stays in the history. */
export const reinstate: Command<{ requestId: Id; reason: string }> = bumpChange("reinstate");

/**
 * Publishes the latest run. The run must be newer than every bump entry, and the inputs it used must still be the stored
 * ones. After this there is no action that changes the window (no reopen).
 */
export const publishWindow: Command<{ windowId: Id }> = (db, ctx, input) => {
  const win = windowFor(db, ctx, input?.windowId);
  if (win.status === "published") throw new DomainError("not_allowed_in_state", "This window is already published.");
  if (win.status !== "proposed") throw new DomainError("not_allowed_in_state", "Run the allocation before you publish.");
  const state = proposalState(win);
  const latest = state.latest;
  if (!latest) throw new DomainError("not_allowed_in_state", "Run the allocation before you publish.");
  if (!state.upToDate) throw new DomainError("conflict", outOfDateMessage(state.bumpChangesSince));
  if (canonical(allocInputs(db, win)) !== canonical(latest.inputs)) throw new DomainError("conflict", INPUTS_CHANGED_MESSAGE);

  win.publishedProposalNo = latest.no;
  win.publishedAt = ctx.now;
  win.publishedBy = actorStamp(db, ctx.actor!);
  win.status = "published";
  win.updatedAt = ctx.now;
  appendAudit(
    db, ctx, "window.published", { kind: "window", id: win.id }, { window: win.id, proposal: latest.no, placed: latest.result.placements.length, waitlisted: latest.result.waitlist.length },
    { facilityId: win.facilityId, windowId: win.id }
  );
};
