// What the interface knows about the signed-in person, derived from the database and the per-tab session.
// Pure: no browser access. The session itself (sessionStorage) lives in lib/client/session.ts.
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Db, Id, OrgKind, RoleKey, VerificationStatus } from "../types";

export interface MembershipView {
  membershipId: Id;
  orgId: Id;
  orgName: string;
  orgKind: OrgKind;
  orgStatus: VerificationStatus;
  /** Active roles only. */
  roles: RoleKey[];
  roleLabels: string[];
}

export interface SessionView {
  accountId: Id;
  name: string;
  email: string;
  mustChangePasscode: boolean;
  memberships: MembershipView[];
  /** The membership for session.orgId, or null until an organisation is chosen. */
  current: MembershipView | null;
}

/**
 * Returns the session when it still points at an enabled account (and, if an organisation was chosen, at a
 * membership that exists); otherwise null, meaning "clear it" (plan 2.5).
 */
export function resolveSession(db: Db, session: ActorRef | null | undefined): ActorRef | null {
  if (!session || typeof session.accountId !== "string") return null;
  const account = db.accounts.find((a) => a.id === session.accountId);
  if (!account || account.disabled) return null;
  const orgId = session.orgId ?? null;
  if (orgId !== null && !db.memberships.some((m) => m.accountId === account.id && m.orgId === orgId)) return null;
  return { accountId: account.id, orgId };
}

export function sessionView(db: Db, session: ActorRef | null | undefined): SessionView | null {
  const s = resolveSession(db, session);
  if (!s) return null;
  const account = db.accounts.find((a) => a.id === s.accountId)!;
  const memberships: MembershipView[] = [];
  for (const m of db.memberships) {
    if (m.accountId !== account.id) continue;
    const org = db.orgs.find((o) => o.id === m.orgId);
    if (!org) continue;
    const roles = m.grants.filter((g) => g.status === "active").map((g) => g.role);
    const custom = org.kind === "facility" ? org.customRoles : [];
    memberships.push({
      membershipId: m.id, orgId: org.id, orgName: org.name, orgKind: org.kind, orgStatus: org.verification.status,
      roles, roleLabels: roles.map((r) => roleLabel(r, custom))
    });
  }
  return {
    accountId: account.id, name: account.name, email: account.email, mustChangePasscode: account.mustChangePasscode,
    memberships, current: memberships.find((m) => m.orgId === s.orgId) ?? null
  };
}

/** Where /home sends this membership (plan 6.1). */
export function homePathFor(m: MembershipView | null): string {
  if (!m) return "/choose-organisation";
  if (m.orgKind === "platform") return m.roles.includes("platform_admin") ? "/admin" : "/ministry";
  return m.orgKind === "firm" ? "/firm" : "/facility";
}

/** "Name · Organisation · Role, Role" for the header and the rail footer. */
export function identityLine(v: SessionView): string {
  const parts = [v.name];
  if (v.current) {
    parts.push(v.current.orgName);
    if (v.current.roleLabels.length) parts.push(v.current.roleLabels.join(", "));
  }
  return parts.join(" · ");
}

/**
 * Console guard (plan 5.6): where a visitor to a console page must go first, or null when the page may render.
 * Expects `view` computed with sessionView(db, session) after the session has been read.
 */
export function consoleRedirect(view: SessionView | null, pathname: string): string | null {
  if (!view) return `/sign-in?next=${encodeURIComponent(pathname || "/home")}`;
  if (view.mustChangePasscode) return "/change-passcode";
  if (!view.current) return "/choose-organisation";
  return null;
}

// ---------- public pages: landing, sign-in chooser, where to go next (M1-14) ----------

/** True once any account holds (or held) the platform_admin role; the same test bootstrapPlatform uses. */
export function platformIsSetUp(db: Db): boolean {
  return db.memberships.some((m) => m.grants.some((g) => g.role === "platform_admin"));
}

/** What `/` shows: first-run set-up, the visitor's list of actions, or (signed in) a redirect to /home. */
export type LandingMode = "setup" | "visitor" | "signed_in";
export function landingMode(db: Db, session: ActorRef | null | undefined): LandingMode {
  if (resolveSession(db, session)) return "signed_in";
  return platformIsSetUp(db) ? "visitor" : "setup";
}

export interface SignInAccount {
  accountId: Id;
  name: string;
  email: string;
  /** Active roles in the organisation of the group this row is listed under. */
  roleLabels: string[];
  mustChangePasscode: boolean;
}
export interface SignInGroup { orgId: Id; orgName: string; orgKind: OrgKind; accounts: SignInAccount[] }

/**
 * Accounts in this browser, grouped by organisation (an account with several memberships is listed under each).
 * `filter` narrows by name, email or organisation name, ignoring case. Accounts that are disabled are left out.
 */
export function signInGroups(db: Db, filter = ""): SignInGroup[] {
  const q = filter.trim().toLowerCase();
  const groups: SignInGroup[] = [];
  // Bad data must never crash the sign-in page (review S4): validateDb refuses it on import, and this skips whatever
  // shape is still wrong (a missing list, a null entry) instead of throwing.
  for (const org of db.orgs ?? []) {
    if (!org || typeof org !== "object") continue;
    const custom = org.kind === "facility" && Array.isArray(org.customRoles) ? org.customRoles : [];
    const accounts: SignInAccount[] = [];
    for (const m of db.memberships ?? []) {
      if (!m || m.orgId !== org.id) continue;
      const account = (db.accounts ?? []).find((a) => a && a.id === m.accountId);
      if (!account || account.disabled) continue;
      const name = String(account.name ?? ""), email = String(account.email ?? "");
      if (q && !(name.toLowerCase().includes(q) || email.includes(q) || String(org.name ?? "").toLowerCase().includes(q))) continue;
      const roles = (Array.isArray(m.grants) ? m.grants : []).filter((g) => g && g.status === "active").map((g) => g.role);
      accounts.push({ accountId: account.id, name, email, roleLabels: roles.map((r) => roleLabel(r, custom)), mustChangePasscode: account.mustChangePasscode });
    }
    if (accounts.length) groups.push({ orgId: org.id, orgName: org.name, orgKind: org.kind, accounts });
  }
  return groups;
}

/** Number of enabled accounts that can sign in (they belong to at least one organisation). */
export function signInAccountCount(db: Db): number {
  return (db.accounts ?? []).filter((a) => a && !a.disabled && (db.memberships ?? []).some((m) => m && m.accountId === a.id)).length;
}

/** The organisation to act for right after signing in: the only one, or null when the person must choose. */
export function defaultOrgFor(db: Db, accountId: Id): Id | null {
  const mine = (db.memberships ?? []).filter((m) => m && m.accountId === accountId);
  return mine.length === 1 ? mine[0].orgId : null;
}

/**
 * Accepts only a path inside this app ("/audit", "/applications/APP-0001"); anything else is ignored.
 * Browsers strip tabs and newlines inside a URL, so a slash, a tab and a second slash would become "//evil.com". The value is therefore
 * refused when it holds any control character or backslash, and it must still resolve to this origin once parsed.
 */
export function safeNext(next: string | undefined | null): string | null {
  if (typeof next !== "string" || next.length === 0 || next.length > 2000 || !next.startsWith("/") || next.startsWith("//")) return null;
  for (let i = 0; i < next.length; i++) {
    const c = next.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || c === 0x5c) return null;
  }
  const BASE = "https://x.invalid";
  try {
    const u = new URL(next, BASE);
    if (u.origin !== BASE) return null;
    const out = u.pathname + u.search + u.hash;
    return out.startsWith("/") && !out.startsWith("//") ? out : null;
  } catch {
    return null;
  }
}

/** Where to go once the passcode is accepted (plan 5.1): forced change, then organisation choice, then `next` or /home. */
export function afterSignInPath(opts: { mustChangePasscode: boolean; orgId: Id | null; next?: string | null }): string {
  if (opts.mustChangePasscode) return "/change-passcode";
  if (opts.orgId === null) return "/choose-organisation";
  return safeNext(opts.next) ?? "/home";
}
