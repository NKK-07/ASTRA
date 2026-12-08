// IndexedDB layer: one versioned document ("meta"/"db"), a content-addressed file store ("blobs") and pre-migration
// "snapshots". Browser only; never import this from a server file. See docs/plan.md sections 2.2 and 2.3.
//
// Rules this file keeps:
//  - loadDb is idempotent: one load per database name (React StrictMode runs effects twice in development).
//  - Nothing but IndexedDB requests is awaited inside a transaction (anything else would close it).
//  - Migration runs inside the same transaction that writes it, so a failing migration changes nothing.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { freeze } from "immer";
import { isEmptyBrowser } from "../domain/backupImport";
import { AppError, StaleError } from "../domain/errors";
import { MIGRATIONS, SCHEMA_VERSION, migrate, type Migration } from "../domain/migrations";
import { emptyDb } from "../domain/schema";
import { DB_VALIDATOR_OPTS, validateDb } from "../domain/validateDb";
import type { Db } from "../domain/types";
import { STORY_DB_NAME, STORY_MODE } from "./mode";

export const DB_NAME = "astratest-bharat";
/** The real database, or the private copy while this tab is in story mode. */
const defaultName = (): string => (STORY_MODE ? STORY_DB_NAME : DB_NAME);
export const IDB_VERSION = 1; // changes only when object stores are added
export const KEEP_SNAPSHOTS = 3;
const OLD_LOCAL_STORAGE_KEY = "astratest-bharat-v1"; // the old seeded state; removed on first boot

export interface StoredDb { schemaVersion: number; rev: number; savedAt: string; data: Db }
export interface StoredBlob { sha256: string; mime: string; size: number; bytes: ArrayBuffer; storedAt: string }
export interface Snapshot { takenAt: string; reason: "pre-migration" | "pre-import"; schemaVersion: number; rev: number; data: unknown }

export interface AstraSchema extends DBSchema {
  meta: { key: string; value: StoredDb };
  blobs: { key: string; value: StoredBlob };
  snapshots: { key: number; value: Snapshot };
}
export type AstraDb = IDBPDatabase<AstraSchema>;

/** The state of the stored document, as the store mirrors it. */
export interface DbState { db: Db; rev: number }

/** The storage the dispatcher writes through. The browser uses idbStorage; tests may use another. */
export interface DbStorage {
  load(): Promise<DbState>;
  /** Writes `next` as revision baseRev + 1 only if the stored revision is still baseRev. Throws StaleError otherwise. */
  commit(baseRev: number, next: Db): Promise<number>;
  reload(): Promise<DbState>;
}

/** A load that failed. `raw` carries the stored data of a failed migration for the "Download raw data" button. */
export class LoadFailure extends AppError {
  constructor(code: AppError["code"], message: string, public raw?: unknown) {
    super(code, message);
    this.name = "LoadFailure";
  }
}

export const MESSAGES = {
  close_other_tabs: "Close other tabs of this app, then reload.",
  blocking: "A newer version of the app was opened in another tab. Reload this tab.",
  newer_schema: "This data was saved by a newer version of the app. Update the app; nothing has been changed.",
  storage_unavailable: "This browser cannot store data for the prototype. Private browsing or blocked site data can cause this."
} as const;

export interface LoadOptions {
  name?: string;
  targetVersion?: number;
  migrations?: Record<number, Migration>;
  now?: string;
  /** IndexedDB version to open. Tests raise it to provoke "blocked". */
  idbVersion?: number;
  /** Called when another tab asks to upgrade the database; this connection has been closed. */
  onBlocking?: () => void;
  /** Replaces navigator.storage.persist (tests). */
  requestPersist?: () => Promise<unknown>;
}

interface Resolved {
  name: string; targetVersion: number; migrations: Record<number, Migration>; now: string; idbVersion: number;
  onBlocking?: () => void; requestPersist: () => Promise<unknown>;
}
interface Loaded { name: string; conn: AstraDb; o: Resolved; flags: { closed: boolean }; latest: DbState }

function resolve(opts: LoadOptions = {}): Resolved {
  return {
    name: opts.name ?? defaultName(),
    targetVersion: opts.targetVersion ?? SCHEMA_VERSION,
    migrations: opts.migrations ?? MIGRATIONS,
    now: opts.now ?? new Date().toISOString(),
    idbVersion: opts.idbVersion ?? IDB_VERSION,
    onBlocking: opts.onBlocking,
    requestPersist: opts.requestPersist ?? (async () => (typeof navigator !== "undefined" ? navigator.storage?.persist?.() : undefined))
  };
}

function openConnection(o: Resolved, flags: { closed: boolean }): Promise<AstraDb> {
  return new Promise<AstraDb>((resolveConn, reject) => {
    let settled = false;
    let conn: AstraDb | undefined;
    const fail = (e: AppError) => { if (!settled) { settled = true; reject(e); } };
    if (typeof indexedDB === "undefined") return fail(new AppError("storage_unavailable", MESSAGES.storage_unavailable));
    openDB<AstraSchema>(o.name, o.idbVersion, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs", { keyPath: "sha256" });
        if (!db.objectStoreNames.contains("snapshots")) db.createObjectStore("snapshots", { autoIncrement: true });
      },
      blocked() { fail(new AppError("close_other_tabs", MESSAGES.close_other_tabs)); },
      blocking() { flags.closed = true; conn?.close(); o.onBlocking?.(); },
      terminated() { flags.closed = true; }
    }).then(
      (c) => { conn = c; if (settled) c.close(); else { settled = true; resolveConn(c); } },
      () => fail(new AppError("storage_unavailable", MESSAGES.storage_unavailable))
    );
  });
}

const isConstraint = (e: unknown) => (e as { name?: string } | null)?.name === "ConstraintError";
const quiet = (p: Promise<unknown>) => p.catch(() => undefined);

/**
 * Reads the stored document, creating it when missing and migrating it when older, all in one readwrite transaction.
 * Used by the first load and by every reload.
 */
async function readOrCreate(conn: AstraDb, o: Resolved): Promise<DbState> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const tx = conn.transaction(["meta", "snapshots"], "readwrite");
    const meta = tx.objectStore("meta");
    const snaps = tx.objectStore("snapshots");
    try {
      const stored = await meta.get("db");
      if (!stored) {
        const rec: StoredDb = { schemaVersion: o.targetVersion, rev: 0, savedAt: o.now, data: emptyDb(o.now) };
        await meta.add(rec, "db"); // add, not put: two first-boot tabs cannot both create
        await tx.done;
        return { db: freeze(rec.data, true), rev: 0 };
      }
      if (stored.schemaVersion > o.targetVersion) {
        await tx.done;
        throw new LoadFailure("newer_schema", MESSAGES.newer_schema);
      }
      if (stored.schemaVersion === o.targetVersion) {
        await tx.done;
        return { db: freeze(stored.data, true), rev: stored.rev };
      }
      // older: snapshot first, then migrate and validate; anything that throws aborts everything
      await snaps.add({ takenAt: o.now, reason: "pre-migration", schemaVersion: stored.schemaVersion, rev: stored.rev, data: stored.data });
      let migrated: Db;
      try {
        migrated = migrate(stored.data, stored.schemaVersion, o.targetVersion, o.migrations);
        const problems = validateDb(migrated, DB_VALIDATOR_OPTS);
        if (problems.length) throw new Error(problems.slice(0, 5).join(" "));
      } catch (e) {
        try { tx.abort(); } catch { /* already finished */ }
        await quiet(tx.done);
        throw new LoadFailure("migration_failed", `The saved data could not be upgraded and was not changed. ${(e as Error).message}`, stored.data);
      }
      const rev = stored.rev + 1;
      await meta.put({ schemaVersion: o.targetVersion, rev, savedAt: o.now, data: migrated }, "db");
      const keys = await snaps.getAllKeys();
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_SNAPSHOTS))) await snaps.delete(k);
      await tx.done;
      return { db: freeze(migrated, true), rev };
    } catch (e) {
      if (e instanceof LoadFailure) throw e;
      await quiet(tx.done);
      if (isConstraint(e)) continue; // another tab created it first: read again
      throw new LoadFailure("storage_unavailable", MESSAGES.storage_unavailable);
    }
  }
  throw new LoadFailure("storage_unavailable", MESSAGES.storage_unavailable);
}

const loads = new Map<string, Promise<Loaded>>();
let persistAsked = false;

async function doLoad(o: Resolved): Promise<Loaded> {
  try { globalThis.localStorage?.removeItem(OLD_LOCAL_STORAGE_KEY); } catch { /* storage may be blocked */ }
  const flags = { closed: false };
  const conn = await openConnection(o, flags);
  let latest: DbState;
  try { latest = await readOrCreate(conn, o); }
  catch (e) { conn.close(); throw e; }
  if (!persistAsked) { persistAsked = true; void Promise.resolve().then(() => o.requestPersist()).catch(() => undefined); }
  return { name: o.name, conn, o, flags, latest };
}

function getLoaded(opts?: LoadOptions): Promise<Loaded> {
  const o = resolve(opts);
  let p = loads.get(o.name);
  if (!p) {
    p = doLoad(o);
    loads.set(o.name, p);
    const mine = p;
    p.catch(() => { if (loads.get(o.name) === mine) loads.delete(o.name); }); // allow a retry after a failure
  }
  return p;
}

/** Loads (and if needed creates or migrates) the document. Concurrent and repeated calls share one load. */
export async function loadDb(opts?: LoadOptions): Promise<DbState> {
  const L = await getLoaded(opts);
  return L.latest;
}

/** Re-reads the stored document through the same checks (after a StaleError or a broadcast from another tab). */
export async function reloadDb(opts?: LoadOptions): Promise<DbState> {
  const L = await getLoaded(opts);
  L.latest = await readOrCreate(L.conn, L.o);
  return L.latest;
}

/** The open connection of the shared load (used by the blob store). */
export async function getConnection(opts?: LoadOptions): Promise<AstraDb> {
  const L = await getLoaded(opts);
  if (L.flags.closed) throw new AppError("newer_schema", MESSAGES.blocking);
  return L.conn;
}

/** Test helper: forget the shared loads so the next call opens a new connection ("another tab"). */
export function __resetLoaderForTests(opts: { close?: boolean } = {}): void {
  if (opts.close !== false) for (const p of loads.values()) void p.then((l) => l.conn.close(), () => undefined);
  loads.clear();
  persistAsked = false;
}

/** The browser's storage for the dispatcher. Each storage object owns the connection it first loaded. */
export function idbStorage(name: string = defaultName(), opts: Omit<LoadOptions, "name"> = {}): DbStorage {
  let pending: Promise<Loaded> | undefined;
  const loaded = () => {
    if (!pending) {
      const p = getLoaded({ ...opts, name });
      pending = p;
      p.catch(() => { if (pending === p) pending = undefined; });
    }
    return pending;
  };

  return {
    async load() { return (await loaded()).latest; },

    async reload() {
      const L = await loaded();
      L.latest = await readOrCreate(L.conn, L.o);
      return L.latest;
    },

    async commit(baseRev, next) {
      const L = await loaded();
      if (L.flags.closed) throw new AppError("newer_schema", MESSAGES.blocking);
      const tx = L.conn.transaction("meta", "readwrite");
      const store = tx.objectStore("meta");
      const stored = await store.get("db");
      // the write is refused unless the stored document is the one this tab built on (plan 2.3)
      if (stored && stored.schemaVersion !== L.o.targetVersion) {
        tx.abort(); await quiet(tx.done);
        throw new AppError("newer_schema", MESSAGES.newer_schema);
      }
      if (!stored || stored.rev !== baseRev) {
        tx.abort(); await quiet(tx.done);
        throw new StaleError();
      }
      const rev = baseRev + 1;
      try {
        await store.put({ schemaVersion: L.o.targetVersion, rev, savedAt: new Date().toISOString(), data: next }, "db");
      } catch (e) {
        await quiet(tx.done); // the failed request also rejects the transaction; nobody else awaits it
        throw e;
      }
      await tx.done;
      L.latest = { db: next, rev };
      return rev;
    }
  };
}

export interface ReplaceOptions extends LoadOptions {
  /**
   * Runs inside the write transaction on the document stored right now (null when there is none). It is where the
   * caller checks that the actor may restore and adds the audit entry; it throws to refuse, and it returns the
   * document to store. It is required so no caller can replace the data without a say from the domain rules.
   */
  prepare: (stored: Db | null) => Db;
}

/**
 * Replaces the stored document and every stored file in one transaction (backup import, docs/plan.md 2.2).
 * The new revision is the current stored one plus 1, so other tabs see a higher number and reload. Before anything is
 * cleared the old document is copied into "snapshots" with the reason "pre-import" (files cannot be kept). Refused
 * when the stored document was written by a newer version of the app.
 */
export async function replaceAll(blobs: StoredBlob[], opts: ReplaceOptions): Promise<DbState> {
  const L = await getLoaded(opts);
  if (L.flags.closed) throw new AppError("newer_schema", MESSAGES.blocking);
  const tx = L.conn.transaction(["meta", "blobs", "snapshots"], "readwrite");
  try {
    const meta = tx.objectStore("meta");
    const store = tx.objectStore("blobs");
    const snaps = tx.objectStore("snapshots");
    const stored = await meta.get("db");
    if (stored && stored.schemaVersion > L.o.targetVersion) throw new AppError("newer_schema", MESSAGES.newer_schema);
    const next = opts.prepare(stored ? stored.data : null);
    const rev = (stored?.rev ?? L.latest.rev) + 1;
    if (stored && !isEmptyBrowser(stored.data)) {
      await snaps.add({ takenAt: new Date().toISOString(), reason: "pre-import", schemaVersion: stored.schemaVersion, rev: stored.rev, data: stored.data });
      const keys = await snaps.getAllKeys();
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_SNAPSHOTS))) await snaps.delete(k);
    }
    await meta.clear();
    await store.clear();
    await meta.put({ schemaVersion: L.o.targetVersion, rev, savedAt: new Date().toISOString(), data: next }, "db");
    for (const b of blobs) await store.put(b);
    await tx.done;
    L.latest = { db: freeze(next, true), rev };
    return L.latest;
  } catch (e) {
    try { tx.abort(); } catch { /* already finished */ }
    await quiet(tx.done);
    throw e;
  }
}
