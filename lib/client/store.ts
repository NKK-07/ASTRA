// The write path and the in-memory mirror of the database. Browser only. See docs/plan.md sections 2.1 to 2.4.
//
// Dispatch pipeline (one queued task per call; nothing is written unless every step passes):
//
//   dispatch(name, jsonInput)
//     queued task:
//       base  = current db (rev R)                              from the mirror, else storage.load()
//       input = JSON round trip of the input                    exactly what a server would receive
//       draft = produce(base, d => COMMANDS[name](d, ctx, input))   pure, synchronous, may throw DomainError
//       assertAuditAppendOnly(base, draft)                      an edited or removed audit entry is a bug
//       storage.commit(R, draft)                                IndexedDB tx: stored rev must still be R, else StaleError
//       onCommitted(draft, R + 1)                               mirror updated; other tabs told via BroadcastChannel
//       return the command's result (for example the created id)
//
// StaleError: the stored document changed in another tab. The dispatcher reloads, hands the fresh state to
// onCommitted and rethrows; the person repeats the action.
import { produce } from "immer";
import { create } from "zustand";
import { COMMANDS } from "../domain/commands";
import type { CommandMap, Ctx, InputIn, ResultIn } from "../domain/commands/types";
import { assertAuditAppendOnly } from "../domain/audit";
import { AppError, DomainError, StaleError, toAppError } from "../domain/errors";
import type { Db } from "../domain/types";
import { recordDiagnostic } from "./diagnostics";
import { idbStorage, type DbState, type DbStorage } from "./idb";
import { SERVER_MODE } from "./mode";
import { postDispatch, type ServerState } from "./serverApi";
import type { Session } from "./session";

export type { DbStorage, DbState } from "./idb";

export interface DispatcherOptions<M extends CommandMap> {
  storage: DbStorage;
  getCtx: () => Ctx;
  /** Called after every commit and after a stale reload, with the state now stored. */
  onCommitted: (db: Db, rev: number) => void;
  /** The state to build on, if the caller keeps a mirror. Falls back to what the dispatcher last saw, then storage.load(). */
  getBase?: () => DbState | null | undefined;
  /** The command registry. Defaults to COMMANDS; tests pass their own. */
  commands?: M;
}

export type Dispatch<M extends CommandMap> = <N extends keyof M & string>(name: N, input: InputIn<M, N>) => Promise<ResultIn<M, N>>;

export function createDispatcher<M extends CommandMap = typeof COMMANDS>(opts: DispatcherOptions<M>): Dispatch<M> {
  const commands = (opts.commands ?? COMMANDS) as CommandMap;
  let tail: Promise<unknown> = Promise.resolve();
  let current: DbState | undefined;

  async function baseState(): Promise<DbState> {
    const fromMirror = opts.getBase?.();
    if (fromMirror) return fromMirror;
    if (!current) current = await opts.storage.load();
    return current;
  }

  async function run(name: string, rawInput: unknown): Promise<unknown> {
    const fail = (e: Error): never => {
      const code = e instanceof DomainError || e instanceof AppError ? e.code : e instanceof StaleError ? "stale" : "unexpected";
      recordDiagnostic(name, code);
      throw e;
    };

    const command = Object.prototype.hasOwnProperty.call(commands, name) ? commands[name] : undefined;
    if (!command) return fail(new DomainError("invalid", `Unknown command "${name}".`));

    let base: DbState;
    try { base = await baseState(); } catch (e) { return fail(toAppError(e)); }

    // Inputs are plain JSON by contract; this is the same shape a server would receive. A BigInt or a circular value
    // is refused here like any other failure (diagnostic recorded, plain message), not thrown raw.
    let input: unknown;
    try { input = rawInput === undefined ? undefined : JSON.parse(JSON.stringify(rawInput)); }
    catch { return fail(new DomainError("invalid", "That input cannot be saved. Nothing was changed.")); }

    let result: unknown;
    let next: Db;
    try {
      const ctx = opts.getCtx();
      next = produce(base.db, (draft) => { result = command(draft, ctx, input); });
      assertAuditAppendOnly(base.db, next);
    } catch (e) {
      return fail(toAppError(e));
    }
    if (next === base.db) return result; // the command changed nothing: nothing to write

    try {
      const rev = await opts.storage.commit(base.rev, next);
      current = { db: next, rev };
      opts.onCommitted(next, rev);
      return result;
    } catch (e) {
      if (e instanceof StaleError) {
        try {
          current = await opts.storage.reload();
          opts.onCommitted(current.db, current.rev);
        } catch { current = undefined; }
      }
      return fail(toAppError(e));
    }
  }

  return ((name: string, input: unknown) => {
    const task = tail.then(() => run(name, input));
    tail = task.then(() => undefined, () => undefined); // a failure must not block the next dispatch
    return task;
  }) as Dispatch<M>;
}

// ---------- the browser instance ----------

export type { Session } from "./session";
export interface LoadErrorInfo { code: string; message: string; raw?: unknown }

export interface AppState {
  status: "loading" | "ready" | "error";
  error: LoadErrorInfo | null;
  db: Db | null;
  rev: number;
  /** "unknown" until DbGate has read the session in the same effect as loadDb. */
  sessionStatus: "unknown" | "ready";
  session: Session | null;
  /** True after a write was refused because another tab saved first; cleared by the next successful write. */
  stale: boolean;
  setStale: (stale: boolean) => void;
  /** Set by sign-out so the console guard sends the person to the landing page, not to the sign-in page. */
  leavingTo: string | null;
  setLeavingTo: (path: string | null) => void;
  setLoaded: (db: Db, rev: number) => void;
  setError: (error: LoadErrorInfo) => void;
  setSession: (session: Session | null) => void;
  setSessionStatus: (s: "unknown" | "ready") => void;
}

/** Nothing here touches browser storage; DbGate calls loadDb in an effect. */
export const useApp = create<AppState>()((set) => ({
  status: "loading",
  error: null,
  db: null,
  rev: 0,
  sessionStatus: "unknown",
  session: null,
  stale: false,
  setStale: (stale) => set({ stale }),
  leavingTo: null,
  setLeavingTo: (leavingTo) => set({ leavingTo }),
  setLoaded: (db, rev) => set({ status: "ready", error: null, db, rev }),
  setError: (error) => set({ status: "error", error }),
  setSession: (session) => set({ session }),
  setSessionStatus: (sessionStatus) => set({ sessionStatus })
}));

/**
 * Reads part of the database. Return a stable reference (the db itself, or a field of it) and derive view models
 * with useMemo; a selector that builds a new object on every call re-renders forever. Only call under DbGate.
 */
export function useDb<T>(select: (db: Db) => T): T {
  return useApp((s) => {
    if (!s.db) throw new Error("useDb was called before the database was loaded. Render it under DbGate.");
    return select(s.db);
  });
}

function ctxFromSession(): Ctx {
  return { now: new Date().toISOString(), actor: useApp.getState().session };
}

const CHANNEL = "astratest-db";

/** Tells other tabs a new revision exists. Without BroadcastChannel the revision check still refuses stale writes. */
export function announce(rev: number): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(CHANNEL);
    ch.postMessage({ type: "db-changed", rev });
    ch.close();
  } catch { /* a closed or unsupported channel must not fail a commit */ }
}

/**
 * Server mode: takes what the server says is now stored. A reply older than what this tab already shows is ignored;
 * the session always follows the server's cookie (it can end, or change organisation, between two replies).
 */
export function applyServerState(st: ServerState): void {
  const app = useApp.getState();
  if (app.status === "ready" && st.rev < app.rev) return;
  app.setSession(st.session);
  app.setSessionStatus("ready");
  app.setLoaded(st.db, st.rev);
}

let serverTail: Promise<unknown> = Promise.resolve();
/** One request at a time, like the local dispatcher, so replies are applied in the order the person acted. */
function serverDispatch(name: string, input: unknown): Promise<unknown> {
  const task = serverTail.then(async () => {
    try {
      const out = await postDispatch(name, input);
      applyServerState(out.state);
      return out.result;
    } catch (e) {
      recordDiagnostic(name, e instanceof DomainError || e instanceof AppError ? e.code : e instanceof StaleError ? "stale" : "unexpected");
      throw e;
    }
  });
  serverTail = task.then(() => undefined, () => undefined);
  return task;
}

const localDispatch = createDispatcher({
  storage: idbStorage(),
  getCtx: ctxFromSession,
  getBase: () => {
    const s = useApp.getState();
    return s.status === "ready" && s.db ? { db: s.db, rev: s.rev } : null;
  },
  onCommitted: (db, rev) => {
    useApp.getState().setLoaded(db, rev);
    announce(rev);
  }
});

const rawDispatch: typeof localDispatch = SERVER_MODE ? (serverDispatch as unknown as typeof localDispatch) : localDispatch;

/** The browser's write path. A StaleError also raises the "changed in another tab" banner in the Shell. */
export const dispatch: typeof rawDispatch = ((name: string, input: unknown) =>
  (rawDispatch as (n: string, i: unknown) => Promise<unknown>)(name, input).then(
    (r) => { if (useApp.getState().stale) useApp.getState().setStale(false); return r; },
    (e) => { if (e instanceof StaleError) useApp.getState().setStale(true); throw e; }
  )) as typeof rawDispatch;
