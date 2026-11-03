import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDB } from "idb";
import { sha256Hex } from "@/lib/core/sha256";
import { AppError, StaleError } from "@/lib/domain/errors";
import type { Migration } from "@/lib/domain/migrations";
import { emptyDb } from "@/lib/domain/schema";
import { SCHEMA_VERSION } from "@/lib/domain/migrations";
import { getBytes, putBytes } from "@/lib/client/blobs";
import { LoadFailure, __resetLoaderForTests, idbStorage, loadDb, reloadDb } from "@/lib/client/idb";

let n = 0;
let name = "";
beforeEach(() => { name = `astra-test-${++n}-${Math.random().toString(36).slice(2)}`; });
afterEach(() => { __resetLoaderForTests(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** Reads the raw stored records, bypassing the app code. */
async function raw(dbName = name) {
  const c = await openDB(dbName);
  const meta = await c.getAll("meta");
  const metaKeys = await c.getAllKeys("meta");
  const snapshots = await c.getAll("snapshots");
  c.close();
  return { meta, metaKeys, snapshots };
}
const noop: Migration = (d) => ({ ...(d as object) });

describe("loadDb", () => {
  it("first load creates exactly one empty document at revision 0", async () => {
    const { db, rev } = await loadDb({ name });
    expect(rev).toBe(0);
    expect(db.accounts).toEqual([]);
    expect(db.meta.instanceId).toMatch(/^[0-9a-f-]{36}$/);
    const r = await raw();
    expect(r.metaKeys).toEqual(["db"]);
    expect(r.meta[0]).toMatchObject({ schemaVersion: SCHEMA_VERSION, rev: 0 });
    expect(r.meta[0].data.meta.instanceId).toBe(db.meta.instanceId);
  });

  it("returns a frozen document (nothing may mutate it outside a command)", async () => {
    const { db } = await loadDb({ name });
    expect(Object.isFrozen(db)).toBe(true);
    expect(Object.isFrozen(db.accounts)).toBe(true);
  });

  it("two concurrent loadDb calls share one load and one document", async () => {
    const [a, b] = await Promise.all([loadDb({ name }), loadDb({ name })]);
    expect(a.db).toBe(b.db);
    expect((await raw()).metaKeys).toEqual(["db"]);
    expect((await loadDb({ name })).db.meta.instanceId).toBe(a.db.meta.instanceId);
  });

  it("two connections booting an empty database still produce one document", async () => {
    const a = loadDb({ name });
    __resetLoaderForTests({ close: false }); // the next call opens a second connection, as another tab would
    const b = loadDb({ name });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.db.meta.instanceId).toBe(rb.db.meta.instanceId);
    const r = await raw();
    expect(r.meta).toHaveLength(1);
    expect(r.meta[0].data.meta.instanceId).toBe(ra.db.meta.instanceId);
  });

  it("removes the old localStorage key", async () => {
    const removed: string[] = [];
    vi.stubGlobal("localStorage", { removeItem: (k: string) => removed.push(k) });
    await loadDb({ name });
    expect(removed).toEqual(["astratest-bharat-v1"]);
  });

  it("asks for persistent storage once, however many callers", async () => {
    const requestPersist = vi.fn(async () => true);
    await Promise.all([loadDb({ name, requestPersist }), loadDb({ name, requestPersist })]);
    await loadDb({ name, requestPersist });
    expect(requestPersist).toHaveBeenCalledTimes(1);
  });

  it("a failing persist request does not fail the load", async () => {
    await expect(loadDb({ name, requestPersist: async () => { throw new Error("denied"); } })).resolves.toBeTruthy();
  });

  it("maps a failed open to storage_unavailable and allows a retry", async () => {
    await loadDb({ name, idbVersion: 3 });
    __resetLoaderForTests();
    // opening at a lower version than exists is a VersionError
    await expect(loadDb({ name, idbVersion: 1 })).rejects.toMatchObject({ code: "storage_unavailable" });
    await expect(loadDb({ name, idbVersion: 3 })).resolves.toBeTruthy();
  });

  it("maps blocked to close_other_tabs, then closes the late connection", async () => {
    const old = await openDB(name, 1, { upgrade(d) { d.createObjectStore("meta"); } }); // an old tab, holding the database
    await expect(loadDb({ name, idbVersion: 2 })).rejects.toMatchObject({ code: "close_other_tabs", message: "Close other tabs of this app, then reload." });
    old.close(); // the pending open now completes and must be closed again by the loader
    await new Promise((r) => setTimeout(r, 20));
    const check = await openDB(name, 3); // would be blocked if the loader still held a connection
    check.close();
  });

  it("a newer version opened elsewhere closes this connection and refuses later writes", async () => {
    const onBlocking = vi.fn();
    const st = idbStorage(name, { onBlocking });
    const { db, rev } = await st.load();
    const upgraded = await openDB(name, 2, { upgrade(d) { d.createObjectStore("extra"); } });
    upgraded.close();
    expect(onBlocking).toHaveBeenCalledTimes(1);
    await expect(st.commit(rev, db)).rejects.toMatchObject({ code: "newer_schema", message: expect.stringContaining("Reload this tab") });
  });
});

describe("commit and the revision guard", () => {
  it("writes revision + 1 and the next load sees it", async () => {
    const st = idbStorage(name);
    const { db, rev } = await st.load();
    const next = { ...db, counters: { ACC: 1 } };
    expect(await st.commit(rev, next)).toBe(1);
    const r = await raw();
    expect(r.meta[0].rev).toBe(1);
    expect(r.meta[0].data.counters).toEqual({ ACC: 1 });
    __resetLoaderForTests();
    expect((await loadDb({ name })).rev).toBe(1);
  });

  it("a stale revision throws StaleError and leaves the stored data unchanged", async () => {
    const a = idbStorage(name);
    const sa = await a.load();
    __resetLoaderForTests({ close: false });
    const b = idbStorage(name); // a second tab
    const sb = await b.load();
    await a.commit(sa.rev, { ...sa.db, counters: { ACC: 1 } });
    const before = JSON.stringify((await raw()).meta);
    await expect(b.commit(sb.rev, { ...sb.db, counters: { ACC: 99 } })).rejects.toBeInstanceOf(StaleError);
    expect(JSON.stringify((await raw()).meta)).toBe(before);
    // the stale tab can reload and then write
    const fresh = await b.reload();
    expect(fresh.rev).toBe(1);
    expect(fresh.db.counters).toEqual({ ACC: 1 });
    expect(await b.commit(fresh.rev, { ...fresh.db, counters: { ACC: 2 } })).toBe(2);
  });

  it("refuses a commit when the stored schemaVersion differs from the code", async () => {
    const st = idbStorage(name);
    const { db, rev } = await st.load();
    const c = await openDB(name);
    const rec = await c.get("meta", "db");
    await c.put("meta", { ...rec, schemaVersion: SCHEMA_VERSION + 1 }, "db");
    c.close();
    const before = JSON.stringify((await raw()).meta);
    await expect(st.commit(rev, { ...db, counters: { ACC: 5 } })).rejects.toMatchObject({ code: "newer_schema" });
    expect(JSON.stringify((await raw()).meta)).toBe(before);
  });

  it("reloadDb picks up what another connection wrote", async () => {
    const a = idbStorage(name);
    const sa = await a.load();
    await loadDb({ name }); // shares a's load
    await a.commit(sa.rev, { ...sa.db, counters: { REC: 4 } });
    const r = await reloadDb({ name });
    expect(r.rev).toBe(1);
    expect(r.db.counters).toEqual({ REC: 4 });
  });

  it("maps a stored newer schema on reload to newer_schema without writing", async () => {
    const st = idbStorage(name);
    await st.load();
    const c = await openDB(name);
    const rec = await c.get("meta", "db");
    await c.put("meta", { ...rec, schemaVersion: 99 }, "db");
    c.close();
    const before = JSON.stringify((await raw()).meta);
    await expect(st.reload()).rejects.toMatchObject({ code: "newer_schema", message: expect.stringContaining("newer version of the app") });
    expect(JSON.stringify((await raw()).meta)).toBe(before);
  });
});

describe("migration on load", () => {
  /** Creates a stored document at schema version 1 and leaves it there. */
  async function seedV1() {
    await loadDb({ name });
    __resetLoaderForTests();
  }

  it("migrates, bumps the revision and writes one snapshot of the old data", async () => {
    await seedV1();
    const { db, rev } = await loadDb({ name, targetVersion: 2, migrations: { 2: noop } });
    expect(rev).toBe(1);
    expect(db.meta.instanceId).toBeTruthy();
    const r = await raw();
    expect(r.meta[0]).toMatchObject({ schemaVersion: 2, rev: 1 });
    expect(r.snapshots).toHaveLength(1);
    expect(r.snapshots[0]).toMatchObject({ reason: "pre-migration", schemaVersion: 1, rev: 0 });
  });

  it("keeps only the newest 3 snapshots after repeated bumps", async () => {
    await seedV1();
    const migrations: Record<number, Migration> = {};
    for (let v = 2; v <= 6; v++) migrations[v] = noop;
    for (let v = 2; v <= 6; v++) {
      __resetLoaderForTests();
      await loadDb({ name, targetVersion: v, migrations });
    }
    const r = await raw();
    expect(r.meta[0]).toMatchObject({ schemaVersion: 6 });
    expect(r.snapshots.map((s) => s.schemaVersion)).toEqual([3, 4, 5]); // snapshots of the versions before the last three bumps
  });

  it("a throwing migration leaves the stored document byte-identical and reports migration_failed with the raw data", async () => {
    await seedV1();
    const before = JSON.stringify(await raw());
    const bad: Migration = () => { throw new Error("boom"); };
    const err = await loadDb({ name, targetVersion: 2, migrations: { 2: bad } }).catch((e) => e);
    expect(err).toBeInstanceOf(LoadFailure);
    expect(err.code).toBe("migration_failed");
    expect((err as LoadFailure).raw).toBeTruthy();
    expect(JSON.stringify(await raw())).toBe(before);
  });

  it("a migration whose result fails validateDb is rejected and changes nothing", async () => {
    await seedV1();
    const before = JSON.stringify(await raw());
    const dropsCollection: Migration = (d) => { const { accounts: _a, ...rest } = d as Record<string, unknown>; return rest; };
    await expect(loadDb({ name, targetVersion: 2, migrations: { 2: dropsCollection } })).rejects.toMatchObject({ code: "migration_failed" });
    expect(JSON.stringify(await raw())).toBe(before);
  });

  it("a missing migration step is migration_failed", async () => {
    await seedV1();
    await expect(loadDb({ name, targetVersion: 3, migrations: { 3: noop } })).rejects.toMatchObject({ code: "migration_failed" });
  });

  it("data saved by a newer version is refused and not changed", async () => {
    await loadDb({ name, targetVersion: 5, migrations: {} });
    __resetLoaderForTests();
    const before = JSON.stringify(await raw());
    await expect(loadDb({ name })).rejects.toMatchObject({ code: "newer_schema" });
    expect(JSON.stringify(await raw())).toBe(before);
  });

  it("StrictMode: two concurrent loads of an old document migrate once", async () => {
    await seedV1();
    await Promise.all([
      loadDb({ name, targetVersion: 2, migrations: { 2: noop } }),
      loadDb({ name, targetVersion: 2, migrations: { 2: noop } })
    ]);
    const r = await raw();
    expect(r.snapshots).toHaveLength(1);
    expect(r.meta[0].rev).toBe(1);
  });

  it("two tabs both finding an old document migrate it once (the second sees the finished migration)", async () => {
    await seedV1();
    const a = loadDb({ name, targetVersion: 2, migrations: { 2: noop } });
    __resetLoaderForTests({ close: false });
    const b = loadDb({ name, targetVersion: 2, migrations: { 2: noop } });
    await Promise.all([a, b]);
    const r = await raw();
    expect(r.snapshots).toHaveLength(1);
    expect(r.meta[0].rev).toBe(1);
  });
});

describe("blob store", () => {
  it("round-trips 10 MB with the same SHA-256", async () => {
    const bytes = new Uint8Array(10 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i += 4099) bytes[i] = (i / 4099) & 255;
    const expected = await sha256Hex(bytes);
    const put = await putBytes(bytes, "application/octet-stream", { name });
    expect(put).toEqual({ sha256: expected, size: bytes.length });
    const back = await getBytes(expected, { name });
    expect(back).not.toBeNull();
    expect(back!.byteLength).toBe(bytes.length);
    expect(await sha256Hex(back!)).toBe(expected);
  });

  it("stores identical bytes once and keeps the first mime type", async () => {
    const a = await putBytes(new TextEncoder().encode("same"), "text/plain", { name });
    const b = await putBytes(new TextEncoder().encode("same"), "text/plain", { name });
    expect(a.sha256).toBe(b.sha256);
    const c = await openDB(name);
    expect(await c.count("blobs")).toBe(1);
    c.close();
  });

  it("hashes a view into a larger buffer by its own bytes only", async () => {
    const whole = new TextEncoder().encode("xxhelloxx");
    const view = whole.subarray(2, 7);
    const { sha256 } = await putBytes(view, "text/plain", { name });
    expect(sha256).toBe(await sha256Hex(new TextEncoder().encode("hello")));
    expect(new TextDecoder().decode((await getBytes(sha256, { name }))!)).toBe("hello");
  });

  it("returns null for a hash this browser does not hold", async () => {
    expect(await getBytes("0".repeat(64), { name })).toBeNull();
  });

  it("maps QuotaExceededError on write to storage_full", async () => {
    await loadDb({ name });
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    const err = await putBytes(new Uint8Array([1, 2, 3]), "application/octet-stream", { name }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("storage_full");
    expect(err.message).toContain("no space left");
  });
});

describe("emptyDb used by the loader", () => {
  it("is a valid starting document", () => {
    expect(emptyDb("2026-11-03T05:00:00.000Z").audit).toEqual([]);
  });
});
