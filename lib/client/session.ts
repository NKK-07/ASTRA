// The per-tab session: which account (and organisation) this tab acts for. sessionStorage, so two tabs can be two
// different people. Not security: the interface says so (docs/plan.md 2.5 and 5.1).
// Nothing here touches sessionStorage at import time; DbGate reads it in an effect.
import { resolveSession } from "../domain/views/session";
import type { ActorRef } from "../domain/stamp";
import type { Db, Id } from "../domain/types";
import { SERVER_MODE } from "./mode";
import { deleteSession, fetchState, putOrganisation } from "./serverApi";
import { applyServerState, dispatch, useApp } from "./store";

export type Session = ActorRef;
export const SESSION_KEY = "astratest.session";

function storage(): Storage | null {
  try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; }
}

/** Reads and shape-checks the stored session. Anything unreadable counts as signed out. */
export function readSession(): Session | null {
  if (SERVER_MODE) return null;
  try {
    const raw = storage()?.getItem(SESSION_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Session> | null;
    if (!v || typeof v.accountId !== "string") return null;
    return { accountId: v.accountId, orgId: typeof v.orgId === "string" ? v.orgId : null };
  } catch { return null; }
}

function writeSession(s: Session | null): void {
  if (SERVER_MODE) return; // the server's cookie is the session; nothing is kept in the page
  try {
    const st = storage();
    if (!st) return;
    if (s) st.setItem(SESSION_KEY, JSON.stringify(s)); else st.removeItem(SESSION_KEY);
  } catch { /* storage may be blocked; the tab then forgets the session on reload */ }
}

/** Reads the stored session and drops it when it no longer fits the data. Returns what is left. */
export function loadSession(db: Db): Session | null {
  const stored = readSession();
  const ok = resolveSession(db, stored);
  if (stored && !ok) writeSession(null);
  return ok;
}

/** Starts a session for this tab (after the passcode was checked). */
export function startSession(session: Session): void {
  writeSession(session);
  const app = useApp.getState();
  app.setLeavingTo(null);
  app.setSession(session);
}

/** Ends this tab's session only. */
export function clearSession(): void {
  writeSession(null);
  useApp.getState().setSession(null);
}

/** Records the sign-out, ends this tab's session and sends the person to the landing page (not the sign-in page). */
export async function signOut(): Promise<void> {
  try { await dispatch("recordSignOut", undefined); } catch { /* the session still ends */ }
  useApp.getState().setLeavingTo("/");
  if (SERVER_MODE) {
    try { await deleteSession(); applyServerState(await fetchState()); } catch { /* the cookie may outlive a failed call; the next load shows it */ }
  }
  clearSession();
}

/** Acts for another organisation of the same account. Returns false when the account has no such membership. */
export function chooseOrganisation(orgId: Id): boolean | Promise<boolean> {
  const { db, session } = useApp.getState();
  if (!db || !session) return false;
  if (SERVER_MODE) {
    return putOrganisation(orgId).then(
      async () => { applyServerState(await fetchState()); useApp.getState().setLeavingTo(null); return true; },
      () => false
    );
  }
  const next = resolveSession(db, { accountId: session.accountId, orgId });
  if (!next || next.orgId !== orgId) return false;
  startSession(next);
  return true;
}
