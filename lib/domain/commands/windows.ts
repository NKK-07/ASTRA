// Reserved windows (docs/plan.md 3.6, M4-02). The range authority of a verified proof range creates a window, opens it
// for slot requests and closes it. Slot requests, allocation and publishing are other commands (M4-03, M4-04).
// Window-level audit entries carry only facilityId and windowId and only counts in their params, never names.
import { addDaysISO, isISODate } from "../../core/dates";
import { fyQuarterOf, inOneQuarter, quarterLabel } from "../../core/quarter";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { assertFacilityCap, assertOwnFacilityCap } from "../permissions";
import { actorStamp } from "../stamp";
import type { Db, Id, ISODate, ReservedWindow, WindowStatus } from "../types";
import type { Command, Ctx } from "./types";

export const DEFAULT_WINDOW_DAYS = 3;
export const MAX_WINDOW_DAYS = 10;
export const PROOF_RANGE_ONLY_MESSAGE = "Reserved windows are for proof ranges only (SOP)";
export const NOT_VERIFIED_MESSAGE = "Reserved windows can be created only once the platform has verified your facility.";
export const CLOSES_BEFORE_MESSAGE = "Requests must close before the first day of the window.";

/** “Q4: Jan–Mar” for the quarter a date falls in. */
export function quarterShort(date: ISODate): string {
  const q = fyQuarterOf(date);
  const months = /\(([^\d)]+?) \d{4}\)/.exec(q.label)?.[1] ?? "";
  return `Q${q.q}: ${months}`;
}
export const quarterMessage = (date: ISODate): string => `All days must fall in one financial-year quarter (${quarterShort(date)}).`;

/** The days of a window: `count` consecutive dates from `start`. Pure; used by the command and by the create form's live preview. */
export function windowDays(start: ISODate, count: number): ISODate[] {
  const out: ISODate[] = [];
  for (let i = 0; i < count; i++) out.push(addDaysISO(start, i));
  return out;
}

export interface CreateWindowInput {
  /** First reserved day. */
  startDate: ISODate;
  /** Number of consecutive days; default 3. */
  dayCount?: number;
  /** Range hours available on each day, 1 to 24. */
  dayHours: number;
  /** Last day on which firms may request a slot; before the first day. */
  closesOn: ISODate;
}

/** Creates a window in draft. Returns its id. */
export const createWindow: Command<CreateWindowInput, { windowId: Id }> = (db, ctx, input) => {
  const facility = assertOwnFacilityCap(db, ctx.actor, "facility.manage_windows");
  if (facility.facilityKind !== "proof_range") throw new DomainError("not_allowed_in_state", PROOF_RANGE_ONLY_MESSAGE);
  if (facility.verification.status !== "verified") throw new DomainError("not_allowed_in_state", NOT_VERIFIED_MESSAGE);

  const start = input?.startDate;
  if (typeof start !== "string" || !isISODate(start)) throw new DomainError("invalid", "Choose the first day of the window.");
  const count = input.dayCount === undefined ? DEFAULT_WINDOW_DAYS : input.dayCount;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > MAX_WINDOW_DAYS) {
    throw new DomainError("invalid", `The number of days must be a whole number from 1 to ${MAX_WINDOW_DAYS}.`);
  }
  const dayHours = input.dayHours;
  if (typeof dayHours !== "number" || !Number.isFinite(dayHours) || dayHours < 1 || dayHours > 24) {
    throw new DomainError("invalid", "Hours per day must be between 1 and 24.");
  }
  const closesOn = input.closesOn;
  if (typeof closesOn !== "string" || !isISODate(closesOn)) throw new DomainError("invalid", "Choose the last day firms can request a slot.");

  const days = windowDays(start, count);
  if (!inOneQuarter(days)) throw new DomainError("invalid", quarterMessage(start));
  if (closesOn >= days[0]) throw new DomainError("invalid", CLOSES_BEFORE_MESSAGE);

  const win: ReservedWindow = {
    id: nextId(db, "WIN"), facilityId: facility.id, quarter: quarterLabel(days[0]), days, dayHours, closesOn, status: "draft",
    proposals: [], bumps: [], createdAt: ctx.now, createdBy: actorStamp(db, ctx.actor!), updatedAt: ctx.now
  };
  db.windows.push(win);
  appendAudit(db, ctx, "window.created", { kind: "window", id: win.id }, { window: win.id, days: days.length }, { facilityId: facility.id, windowId: win.id });
  return { windowId: win.id };
};

function windowFor(db: Db, ctx: Ctx, windowId: unknown): ReservedWindow {
  const win = typeof windowId === "string" ? db.windows.find((w) => w.id === windowId) : undefined;
  // Capability and ownership first: a foreign actor learns nothing about whether the window exists.
  if (!win) {
    assertOwnFacilityCap(db, ctx.actor, "facility.manage_windows");
    throw new DomainError("not_found", "That window does not exist.");
  }
  assertFacilityCap(db, ctx.actor, win.facilityId, "facility.manage_windows");
  return win;
}

function move(win: ReservedWindow, from: WindowStatus, to: WindowStatus, now: string, why: string): void {
  if (win.status !== from) throw new DomainError("not_allowed_in_state", why);
  win.status = to;
  win.updatedAt = now;
}

/** draft → open: firms with an approved application can now request a slot. */
export const openWindow: Command<{ windowId: Id }> = (db, ctx, input) => {
  const win = windowFor(db, ctx, input?.windowId);
  move(win, "draft", "open", ctx.now, win.status === "open" ? "This window is already open." : "Only a draft window can be opened.");
  appendAudit(db, ctx, "window.opened", { kind: "window", id: win.id }, { window: win.id }, { facilityId: win.facilityId, windowId: win.id });
};

/**
 * open → closed: no more slot requests. Allowed any day (the range authority may close early); on or after the closing
 * date the window is simply no longer accepting requests either way.
 */
export const closeWindow: Command<{ windowId: Id }> = (db, ctx, input) => {
  const win = windowFor(db, ctx, input?.windowId);
  move(win, "open", "closed", ctx.now, "Only an open window can be closed.");
  appendAudit(db, ctx, "window.closed", { kind: "window", id: win.id }, { window: win.id }, { facilityId: win.facilityId, windowId: win.id });
};
