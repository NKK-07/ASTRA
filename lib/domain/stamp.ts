// Who did something, frozen at that moment (ActorStamp). Never re-resolved later.
import { DomainError } from "./errors";
import type { ActorStamp, Db, Id, RoleKey } from "./types";

/** The acting account and the organisation it acts for. orgId is null until an organisation is chosen (plan 2.5). */
export interface ActorRef { accountId: Id; orgId: Id | null }

export function activeRoles(db: Db, accountId: Id, orgId: Id): RoleKey[] {
  const m = db.memberships.find((x) => x.accountId === accountId && x.orgId === orgId);
  return m ? m.grants.filter((g) => g.status === "active").map((g) => g.role) : [];
}

/**
 * Builds the stamp for an actor. With orgId null it uses the account's first membership (sign-in before an
 * organisation is chosen). Throws when the account or organisation does not exist.
 */
export function actorStamp(db: Db, actor: ActorRef): ActorStamp {
  const account = db.accounts.find((a) => a.id === actor.accountId);
  if (!account) throw new DomainError("not_found", "That account does not exist.");
  const orgId = actor.orgId ?? db.memberships.find((m) => m.accountId === account.id)?.orgId ?? null;
  if (!orgId) throw new DomainError("not_found", "That account does not belong to an organisation.");
  const org = db.orgs.find((o) => o.id === orgId);
  if (!org) throw new DomainError("not_found", "That organisation does not exist.");
  return { accountId: account.id, name: account.name, orgId: org.id, orgName: org.name, orgKind: org.kind, roles: activeRoles(db, account.id, org.id) };
}
