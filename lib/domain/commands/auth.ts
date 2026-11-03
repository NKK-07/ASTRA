// Accounts and sign-in. Passcodes are hashed in the browser BEFORE dispatch (commands are synchronous), so the
// inputs here carry a PasscodeHash record, never a plain passcode. See docs/plan.md 5.1 and 5.2.
import { passcodeRecordProblem, type PasscodeHash } from "../../core/passcode";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import type { Account, ActorStamp, ChecklistLayer, Db, Id, Membership, PlatformOrg } from "../types";
import type { Command } from "./types";

export const MAX_NAME_LENGTH = 120;
export const MAX_EMAIL_LENGTH = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trimmed and lower-cased, as stored. */
export const normalizeEmail = (email: string): string => String(email ?? "").trim().toLowerCase();

export function assertName(label: string, value: unknown): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) throw new DomainError("invalid", `${label} is required.`);
  if (v.length > MAX_NAME_LENGTH) throw new DomainError("invalid", `${label} can be at most ${MAX_NAME_LENGTH} characters.`);
  return v;
}

export function assertEmail(value: unknown): string {
  const e = normalizeEmail(value as string);
  if (!EMAIL_RE.test(e) || e.length > MAX_EMAIL_LENGTH) throw new DomainError("invalid", "Enter an email address like name@example.com.");
  return e;
}

export function assertPasscodeRecord(p: unknown): PasscodeHash {
  const problem = passcodeRecordProblem(p);
  if (problem) throw new DomainError("invalid", problem);
  return p as PasscodeHash;
}

export interface NewAccountInput { name: string; email: string; passcode: PasscodeHash }

/**
 * Shared by bootstrap, adding people and (later) registration. Validates, refuses a duplicate email, pushes the
 * account and returns it. `createdBy` is null for self-registration and bootstrap.
 */
export function createAccount(db: Db, now: string, input: NewAccountInput, opts: { createdBy: Id | null; mustChangePasscode: boolean }): Account {
  const name = assertName("Name", input?.name);
  const email = assertEmail(input?.email);
  const passcode = assertPasscodeRecord(input?.passcode);
  if (db.accounts.some((a) => a.email === email)) throw new DomainError("conflict", "An account with this email already exists in this browser.");
  const account: Account = {
    id: nextId(db, "ACC"), name, email, passcode, mustChangePasscode: opts.mustChangePasscode,
    createdAt: now, createdBy: opts.createdBy, disabled: false
  };
  db.accounts.push(account);
  return account;
}

export interface BootstrapInput extends NewAccountInput { orgName: string }

/** First admin. Refused once any platform_admin grant exists. The grant is made by the new admin's own stamp (5.2, 3.8). */
export const bootstrapPlatform: Command<BootstrapInput, { accountId: Id; orgId: Id }> = (db, ctx, input) => {
  if (db.memberships.some((m) => m.grants.some((g) => g.role === "platform_admin"))) {
    throw new DomainError("conflict", "The platform is already set up. Sign in instead.");
  }
  const orgName = assertName("Platform organisation name", input?.orgName);
  const account = createAccount(db, ctx.now, input, { createdBy: null, mustChangePasscode: false });

  const orgId = nextId(db, "ORG");
  // The admin's own stamp, built by hand because the grant that gives the role is created in the same step.
  const stamp: ActorStamp = { accountId: account.id, name: account.name, orgId, orgName, orgKind: "platform", roles: ["platform_admin"] };
  const org: PlatformOrg = {
    id: orgId, kind: "platform", name: orgName, createdAt: ctx.now, createdBy: account.id,
    verification: { status: "verified", history: [{ kind: "bootstrapped", note: "Created at platform set-up", by: stamp, at: ctx.now }] }
  };
  db.orgs.push(org);

  const membership: Membership = {
    id: nextId(db, "MEM"), accountId: account.id, orgId, createdAt: ctx.now,
    grants: [{ role: "platform_admin", status: "active", grantedBy: stamp, grantedAt: ctx.now }]
  };
  db.memberships.push(membership);

  const layer: ChecklistLayer = {
    id: "platform", kind: "platform", draft: { lines: [], questions: [], overrides: [] }, versions: [], nextLineNo: 1, nextQuestionNo: 1
  };
  db.checklistLayers.push(layer);

  appendAudit(db, ctx, "platform.bootstrapped", { kind: "org", id: orgId }, { org: orgName }, {}, { actorOverride: { accountId: account.id, orgId } });
  return { accountId: account.id, orgId };
};

/**
 * Records a sign-in. The passcode was checked in the browser before this runs (prototype authentication), so this
 * command only writes the audit entry, stamped with the account that signed in. `orgId` is null when the account
 * has several memberships and has not chosen yet.
 */
export const recordSignIn: Command<{ accountId: Id; orgId: Id | null }, { mustChangePasscode: boolean }> = (db, ctx, input) => {
  const account = db.accounts.find((a) => a.id === input?.accountId);
  if (!account || account.disabled) throw new DomainError("not_found", "That account cannot sign in.");
  const orgId = input.orgId ?? null;
  if (!db.memberships.some((m) => m.accountId === account.id)) throw new DomainError("invalid", "That account does not belong to an organisation.");
  if (orgId !== null && !db.memberships.some((m) => m.accountId === account.id && m.orgId === orgId)) {
    throw new DomainError("invalid", "That account does not belong to that organisation.");
  }
  appendAudit(db, ctx, "auth.signed_in", { kind: "account", id: account.id }, {}, {}, { actorOverride: { accountId: account.id, orgId } });
  return { mustChangePasscode: account.mustChangePasscode };
};

/** Records a sign-out. With no session there is nothing to record, so nothing is written. */
export const recordSignOut: Command<void> = (db, ctx) => {
  const actor = ctx.actor;
  if (!actor || !db.accounts.some((a) => a.id === actor.accountId)) return;
  appendAudit(db, ctx, "auth.signed_out", { kind: "account", id: actor.accountId }, {}, {});
};

export interface ChangePasscodeInput {
  /** The hash the browser checked the current passcode against; refused if it changed meanwhile (another tab). */
  previousHashB64: string;
  passcode: PasscodeHash;
}

/** Sets a new passcode for the signed-in account and clears the forced-change flag. The current passcode was verified in the browser. */
export const changePasscode: Command<ChangePasscodeInput> = (db, ctx, input) => {
  if (!ctx.actor) throw new DomainError("forbidden", "Sign in first.");
  const account = db.accounts.find((a) => a.id === ctx.actor!.accountId);
  if (!account || account.disabled) throw new DomainError("not_found", "That account does not exist.");
  const next = assertPasscodeRecord(input?.passcode);
  if (account.passcode.hashB64 !== input.previousHashB64) {
    throw new DomainError("conflict", "Your passcode changed in another tab. Sign in again with the new passcode.");
  }
  account.passcode = next;
  account.mustChangePasscode = false;
  appendAudit(db, ctx, "auth.passcode_changed", { kind: "account", id: account.id }, {}, {});
};
