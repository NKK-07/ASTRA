"use client";
// Opens the browser database before any page renders (docs/plan.md 2.2, 2.5 and 6.1).
// Nothing runs at import time or during render: the first render is the loading screen; the secure-context check,
// loadDb, the session read and the BroadcastChannel subscription all happen in effects.
import { Suspense, useEffect, type ReactNode } from "react";
import { downloadBlob } from "@/lib/client/files";
import { LoadFailure, MESSAGES, loadDb, reloadDb } from "@/lib/client/idb";
import { clearSession, loadSession } from "@/lib/client/session";
import { useApp, type LoadErrorInfo } from "@/lib/client/store";
import { INSECURE_CONTEXT_MESSAGE, cryptoAvailable } from "@/lib/core/passcode";
import { resolveSession } from "@/lib/domain/views/session";
import { Button, Head, LoadingScreen, Panel } from "./ui";

const BROADCAST = "astratest-db";

const SCREENS: Record<string, { title: string; body: string }> = {
  insecure_context: { title: "Secure connection needed", body: INSECURE_CONTEXT_MESSAGE },
  storage_unavailable: {
    title: "Storage is blocked",
    body: "This browser is blocking local storage (IndexedDB), so the prototype cannot run. Try a normal (not private) window or another browser."
  },
  close_other_tabs: { title: "Close other tabs", body: MESSAGES.close_other_tabs },
  blocking: { title: "Reload this tab", body: MESSAGES.blocking },
  newer_schema: { title: "Newer data found", body: MESSAGES.newer_schema },
  migration_failed: { title: "Saved data could not be upgraded", body: "" }
};

function failureOf(e: unknown): LoadErrorInfo {
  if (e instanceof LoadFailure) return { code: e.code, message: e.message, raw: e.raw };
  const code = (e as { code?: string } | null)?.code;
  if (code && code in SCREENS) return { code, message: (e as Error).message };
  return { code: "unexpected", message: "Something went wrong while opening the data stored in this browser." };
}

function GateError({ error }: { error: LoadErrorInfo }) {
  const screen = SCREENS[error.code];
  const body = error.code === "migration_failed" ? error.message : screen?.body ?? error.message;
  return (
    <div className="view">
      <Head title={screen?.title ?? "The prototype cannot start"} />
      <Panel>
        <div className="pb stack">
          <p role="alert">{body}</p>
          {error.code === "migration_failed" && error.raw !== undefined ? (
            <div>
              <Button onClick={() => downloadBlob(new Blob([JSON.stringify(error.raw)], { type: "application/octet-stream" }), "astratest-raw-data.json")}>
                Download raw data
              </Button>
            </div>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

export default function DbGate({ children }: { children: ReactNode }) {
  const status = useApp((s) => s.status);
  const error = useApp((s) => s.error);

  // Load once. loadDb is idempotent, so React StrictMode's second run shares the first run's load.
  useEffect(() => {
    let cancelled = false;
    const app = useApp.getState();
    if (!window.isSecureContext || !cryptoAvailable()) {
      app.setError({ code: "insecure_context", message: INSECURE_CONTEXT_MESSAGE });
      return;
    }
    loadDb({ onBlocking: () => useApp.getState().setError({ code: "blocking", message: MESSAGES.blocking }) }).then(
      ({ db, rev }) => {
        if (cancelled) return;
        const s = useApp.getState();
        // session first, then the database: when status turns "ready" the session is already known (no sign-in flash)
        s.setSession(loadSession(db));
        s.setSessionStatus("ready");
        s.setLoaded(db, rev);
      },
      (e) => { if (!cancelled) useApp.getState().setError(failureOf(e)); }
    );
    return () => { cancelled = true; };
  }, []);

  // Other tabs announce new revisions; reload through the same checks.
  useEffect(() => {
    if (status !== "ready" || typeof BroadcastChannel === "undefined") return;
    let ch: BroadcastChannel | undefined;
    try {
      ch = new BroadcastChannel(BROADCAST);
      ch.onmessage = (ev: MessageEvent) => {
        const rev = (ev.data as { type?: string; rev?: number } | null)?.rev;
        if (typeof rev !== "number" || rev <= useApp.getState().rev) return;
        reloadDb().then(
          ({ db, rev: r }) => { if (r > useApp.getState().rev) useApp.getState().setLoaded(db, r); },
          (e) => useApp.getState().setError(failureOf(e))
        );
      };
    } catch { /* an unsupported channel only means no live refresh; stale writes are still refused */ }
    return () => ch?.close();
  }, [status]);

  // A session that no longer fits the data (account removed, membership gone, disabled) is cleared.
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  useEffect(() => {
    if (db && session && !resolveSession(db, session)) clearSession();
  }, [db, session]);

  if (status === "error" && error) return <GateError error={error} />;
  if (status !== "ready") return <LoadingScreen />;
  // Pages read their query string with useQuery (lib/client/query.ts), which needs a Suspense boundary above it.
  return <Suspense fallback={<LoadingScreen />}>{children}</Suspense>;
}
