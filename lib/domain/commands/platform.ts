// Platform-level commands: adding platform people and backup bookkeeping. See docs/plan.md 5.2 and 2.2.
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { nextId } from "../ids";
import { assertPlatformCap } from "../permissions";
import { actorStamp } from "../stamp";
import { roleLabel } from "../roles";
import type { FacilityOrg, Id, Membership, RoleKey } from "../types";
import type { PasscodeHash } from "../../core/passcode";
import { assertPasscodeRecord, createAccount, type NewAccountInput } from "./auth";
import type { Command } from "./types";

export type PlatformMemberRole = "platform_admin" | "mod_oversight";

export interface AddPlatformMemberInput extends NewAccountInput { role: PlatformMemberRole }

/**
 * An admin creates a platform admin or MoD oversight account. The account must choose its own passcode at first
 * sign-in (mustChangePasscode), so the creator does not keep knowing it.
 */
export const addPlatformMember: Command<AddPlatformMemberInput, { accountId: Id; membershipId: Id }> = (db, ctx, input) => {
  assertPlatformCap(db, ctx.actor, "platform.manage_people");
  if (input?.role !== "platform_admin" && input?.role !== "mod_oversight") throw new DomainError("invalid", "Choose platform admin or MoD oversight.");
  const actor = ctx.actor!;
  const by = actorStamp(db, actor);
  const org = db.orgs.find((o) => o.id === actor.orgId)!;

  const account = createAccount(db, ctx.now, input, { createdBy: actor.accountId, mustChangePasscode: true });
  const membership: Membership = {
    id: nextId(db, "MEM"), accountId: account.id, orgId: org.id, createdAt: ctx.now,
    grants: [{ role: input.role, status: "active", grantedBy: by, grantedAt: ctx.now }]
  };
  db.memberships.push(membership);

  appendAudit(db, ctx, "account.created", { kind: "account", id: account.id }, { account: account.name }, {});
  appendAudit(db, ctx, "member.added", { kind: "membership", id: membership.id }, { account: account.name, org: org.name, role: input.role }, {});
  return { accountId: account.id, membershipId: membership.id };
};

export const RESET_SELF_MESSAGE = "Use your account page to change your own passcode.";
export const RESET_NOT_PLATFORM_ONLY_MESSAGE = "That account also belongs to a firm or a facility, so an admin cannot reset its passcode.";

export interface ResetPasscodeInput { accountId: Id; passcode: PasscodeHash }

/**
 * A platform admin sets a new initial passcode for another person who works for the platform (an admin or a MoD
 * oversight account) and makes them choose their own at next sign-in. It covers the case the prototype otherwise cannot:
 * a platform person who forgot their passcode (review NIT 12). It does not reach firm or facility accounts, so it cannot
 * be used to act as one; and nobody resets their own passcode here (changePasscode does that, with the current one).
 */
export const resetPasscode: Command<ResetPasscodeInput> = (db, ctx, input) => {
  assertPlatformCap(db, ctx.actor, "platform.manage_people");
  const actor = ctx.actor!;
  const target = db.accounts.find((a) => a.id === input?.accountId);
  if (!target || !db.memberships.some((m) => m.accountId === target.id && m.orgId === actor.orgId)) {
    throw new DomainError("not_found", "That person does not work for the platform.");
  }
  if (target.id === actor.accountId) throw new DomainError("invalid", RESET_SELF_MESSAGE);
  if (db.memberships.some((m) => m.accountId === target.id && m.orgId !== actor.orgId)) throw new DomainError("forbidden", RESET_NOT_PLATFORM_ONLY_MESSAGE);
  const next = assertPasscodeRecord(input.passcode);
  target.passcode = next;
  target.mustChangePasscode = true;
  appendAudit(db, ctx, "auth.passcode_reset", { kind: "account", id: target.id }, { account: target.name }, {});
};

const count = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

/** Remembers when the last backup was taken (for the "Never backed up" warning) and audits it. */
export const backupExported: Command<{ files: number; bytes: number } | undefined> = (db, ctx, input) => {
  assertPlatformCap(db, ctx.actor, "platform.backup");
  db.meta.lastBackupAt = ctx.now;
  appendAudit(db, ctx, "backup.exported", { kind: "backup", id: "backup" }, { files: count(input?.files), bytes: count(input?.bytes) }, {});
};

// There is no "backupImported" command: the import entry is written inside the restore transaction itself
// (lib/domain/backupImport.ts, lib/client/backup.ts), so it cannot be requested on its own (review S2).

// ---------- verification of firms and facilities (docs/plan.md 5.3, 5.4, 3.8) ----------

export const DEFAULT_VERIFY_NOTE = "Registration documents checked by a person; no registry lookup";
export const SELF_VERIFY_MESSAGE = "You are a member of this organisation, so another admin must verify it.";
const MAX_DECISION_NOTE = 500;

export interface DecideVerificationInput { orgId: Id; decision: "verify" | "reject"; note: string }

/**
 * A platform admin verifies or rejects a pending firm or facility. The note says what was checked (verify) or why it was
 * rejected (reject); the registrant sees it exactly as written. An admin who has any membership in the organisation
 * cannot decide it. Rejected organisations are not decided again: they resubmit first.
 */
export const decideVerification: Command<DecideVerificationInput, { status: "verified" | "rejected" }> = (db, ctx, input) => {
  assertPlatformCap(db, ctx.actor, "platform.verify_orgs");
  const actor = ctx.actor!;
  if (input?.decision !== "verify" && input?.decision !== "reject") throw new DomainError("invalid", "Choose verify or reject.");
  const org = db.orgs.find((o) => o.id === input.orgId);
  if (!org || org.kind === "platform") throw new DomainError("not_found", "That firm or facility does not exist.");
  if (db.memberships.some((m) => m.orgId === org.id && m.accountId === actor.accountId)) throw new DomainError("forbidden", SELF_VERIFY_MESSAGE);
  if (org.verification.status !== "pending") {
    throw new DomainError("not_allowed_in_state", org.verification.status === "verified" ? "This organisation is already verified." : "This registration was rejected. It can be decided again after it is resubmitted.");
  }
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note) throw new DomainError("invalid", input.decision === "verify" ? "Say what was checked." : "Give the reason for rejecting. The registrant will read it.");
  if (note.length > MAX_DECISION_NOTE) throw new DomainError("invalid", `The note can be at most ${MAX_DECISION_NOTE} characters.`);

  const verified = input.decision === "verify";
  org.verification.history.push({ kind: verified ? "verified" : "rejected", note, by: actorStamp(db, actor), at: ctx.now });
  org.verification.status = verified ? "verified" : "rejected";
  appendAudit(db, ctx, verified ? "org.verified" : "org.rejected", { kind: "org", id: org.id }, { org: org.name }, org.kind === "firm" ? { firmId: org.id } : { facilityId: org.id });
  return { status: org.verification.status };
};

export const SELF_CONFIRM_MESSAGE = "You are a member of this facility, so another admin must confirm this appointment.";
export const VERIFY_FACILITY_FIRST_MESSAGE = "Verify the facility first.";

export interface ConfirmRoleGrantInput { membershipId: Id; role: RoleKey; decision: "confirm" | "refuse"; note?: string }

/**
 * A platform admin confirms or refuses a role that waits for confirmation (the range authority). Only a verified
 * proof-range facility's appointment can be confirmed. The admin may not be a member of the facility or the person appointed.
 */
export const confirmRoleGrant: Command<ConfirmRoleGrantInput> = (db, ctx, input) => {
  assertPlatformCap(db, ctx.actor, "platform.confirm_roles");
  const actor = ctx.actor!;
  if (input?.decision !== "confirm" && input?.decision !== "refuse") throw new DomainError("invalid", "Choose confirm or refuse.");
  const membership = db.memberships.find((m) => m.id === input.membershipId);
  const grant = membership?.grants.find((g) => g.role === input.role && g.status === "pending_confirmation");
  if (!membership || !grant) throw new DomainError("not_found", "That appointment is not waiting for confirmation.");
  const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === membership.orgId);
  if (!facility) throw new DomainError("not_found", "That appointment does not belong to a facility.");
  if (membership.accountId === actor.accountId) throw new DomainError("forbidden", "You cannot decide your own appointment.");
  if (db.memberships.some((m) => m.orgId === facility.id && m.accountId === actor.accountId)) throw new DomainError("forbidden", SELF_CONFIRM_MESSAGE);

  const confirm = input.decision === "confirm";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > MAX_DECISION_NOTE) throw new DomainError("invalid", `The note can be at most ${MAX_DECISION_NOTE} characters.`);
  if (confirm) {
    if (facility.verification.status !== "verified") throw new DomainError("not_allowed_in_state", VERIFY_FACILITY_FIRST_MESSAGE);
    if (facility.facilityKind !== "proof_range") throw new DomainError("not_allowed_in_state", "A range authority is appointed only at a proof range.");
  } else if (!note) {
    throw new DomainError("invalid", "Give the reason for refusing. The facility owner will read it.");
  }

  const account = db.accounts.find((a) => a.id === membership.accountId);
  grant.status = confirm ? "active" : "refused";
  grant.decidedBy = actorStamp(db, actor);
  grant.decidedAt = ctx.now;
  if (note) grant.note = note;
  appendAudit(db, ctx, confirm ? "role.confirmed" : "role.refused", { kind: "membership", id: membership.id },
    { role: roleLabel(input.role, facility.customRoles), account: account?.name ?? "" }, { facilityId: facility.id });
};
