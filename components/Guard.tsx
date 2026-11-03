"use client";
// Guards for console pages (docs/plan.md 5.6). Redirects happen in effects (router.replace), never during render.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";
import { useApp } from "@/lib/client/store";
import { can, type Cap } from "@/lib/domain/permissions";
import { consoleRedirect, sessionView } from "@/lib/domain/views/session";
import { ButtonLink, Head, LoadingScreen, Panel } from "./ui";

/** The signed-in person as a view model, or null. Safe under DbGate only. */
export function useSessionView() {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  return useMemo(() => (db ? sessionView(db, session) : null), [db, session]);
}

/**
 * Renders the loading screen until the session has been read (so a hard reload never flashes the sign-in page),
 * then sends the visitor on when they must sign in, change a forced passcode or choose an organisation.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/home";
  const sessionStatus = useApp((s) => s.sessionStatus);
  const leavingTo = useApp((s) => s.leavingTo);
  const hasDb = useApp((s) => s.db !== null);
  const view = useSessionView();
  const ready = sessionStatus === "ready" && hasDb;
  const target = ready ? (view ? consoleRedirect(view, pathname) : leavingTo ?? consoleRedirect(null, pathname)) : null;

  useEffect(() => { if (target) router.replace(target); }, [target, router]);

  if (!ready || target) return <LoadingScreen />;
  return <>{children}</>;
}

/** Shown in place of a page the current organisation context cannot open. The URL stays. */
export function NoAccess() {
  const view = useSessionView();
  const cur = view?.current;
  return (
    <div className="stack">
      <Head title="No access" />
      <Panel>
        <div className="pb stack">
          <p>
            Your current organisation ({cur?.orgName ?? "none chosen"}{cur && cur.roleLabels.length ? `, ${cur.roleLabels.join(", ")}` : ""}) cannot open this page.
          </p>
          <div className="row">
            <ButtonLink href="/home" variant="primary">Go to my home</ButtonLink>
            {view && view.memberships.length > 1 ? <Link href="/choose-organisation" className="btn">Switch organisation</Link> : null}
          </div>
        </div>
      </Panel>
    </div>
  );
}

/**
 * Renders the page only when the person's active roles give the capability (any one of them if several are listed).
 * Otherwise the no-access panel. Use inside RequireSession.
 */
export function RequireCap({ cap, children }: { cap: Cap | Cap[]; children: ReactNode }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const caps = Array.isArray(cap) ? cap : [cap];
  const allowed = !!db && caps.some((c) => can(db, session, c));
  return allowed ? <>{children}</> : <NoAccess />;
}
