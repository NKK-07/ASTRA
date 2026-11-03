import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearDiagnostics, getDiagnostics } from "@/lib/client/diagnostics";
import { __resetLoaderForTests, idbStorage, loadDb, type DbStorage } from "@/lib/client/idb";
import { createDispatcher, useApp } from "@/lib/client/store";
import { appendAudit } from "@/lib/domain/audit";
import type { Command } from "@/lib/domain/commands/types";
import { AppError, DomainError, StaleError } from "@/lib/domain/errors";
import { nextId } from "@/lib/domain/ids";
import { emptyDb } from "@/lib/domain/schema";
import { FIXED_NOW, newHarness, openAnotherTab, uniqueDbName } from "./helpers";

// Throwaway commands that exercise the write path. The real ones arrive in M1-10 and later.
const addAccount: Command<{ name: string }, { id: string }> = (d, ctx, input) => {
  const id = nextId(d, "ACC");
  d.accounts.push({
    id, name: input.name, email: `${id}@example.com`, createdAt: ctx.now, createdBy: null, mustChangePasscode: false, disabled: false,
    passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "AA==", hashB64: "AA==" }
  });
  return { id };
};
const count: Command<void, number> = (d) => { d.counters.X = (d.counters.X ?? 0) + 1; return d.counters.X; };
const failAfterWriting: Command<void> = (d) => { d.counters.X = 99; throw new DomainError("invalid", "No."); };
const echo: Command<unknown, unknown> = (_d, _c, input) => input;
const noChange: Command<void, string> = () => "nothing";
/** Writes the audit trail the way bootstrap does: no signed-in actor, so it names the account itself. */
const auditAs: Command<{ accountId: string }> = (d, ctx, input) => {
  appendAudit(d, ctx, "auth.signed_in", { kind: "account", id: input.accountId }, {}, {}, { actorOverride: { accountId: input.accountId, orgId: null } });
};
const auditNoActor: Command<void> = (d, ctx) => { appendAudit(d, ctx, "auth.signed_out", { kind: "account", id: "ACC-0001" }, {}, {}); };
const tamperFirstAudit: Command<void> = (d) => { d.audit[0].params = { tampered: 1 }; };
const dropFirstAudit: Command<void> = (d) => { d.audit.shift(); };
/** Creates an account, an organisation and a membership by hand so actor stamps can resolve. */
const seedOrg: Command<void> = (d, ctx) => {
  const acc = nextId(d, "ACC"); const org = nextId(d, "ORG");
  d.accounts.push({ id: acc, name: "Asha", email: "a@example.com", createdAt: ctx.now, createdBy: null, mustChangePasscode: false, disabled: false, passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "AA==", hashB64: "AA==" } });
  d.orgs.push({ id: org, kind: "platform", name: "Platform", createdAt: ctx.now, createdBy: acc, verification: { status: "verified", history: [] } });
  d.memberships.push({ id: nextId(d, "MEM"), accountId: acc, orgId: org, createdAt: ctx.now, grants: [] });
};

const COMMANDS = { addAccount, count, failAfterWriting, echo, noChange, auditAs, auditNoActor, tamperFirstAudit, dropFirstAudit, seedOrg };

beforeEach(() => clearDiagnostics());
afterEach(() => __resetLoaderForTests());

describe("dispatcher", () => {
  it("returns the command result and stores revision 1", async () => {
    const h = newHarness(COMMANDS);
    const r = await h.dispatch("addAccount", { name: "Asha" });
    expect(r).toEqual({ id: "ACC-0001" });
    const raw = await h.raw();
    expect(raw.rev).toBe(1);
    expect(raw.data.accounts.map((a) => a.id)).toEqual(["ACC-0001"]);
    expect(h.state()?.rev).toBe(1);
    expect(Object.isFrozen(h.state()?.db)).toBe(true);
  });

  it("two queued dispatches serialise, and the second sees the first", async () => {
    const h = newHarness(COMMANDS);
    const [a, b, c] = await Promise.all([h.dispatch("count", undefined), h.dispatch("count", undefined), h.dispatch("count", undefined)]);
    expect([a, b, c]).toEqual([1, 2, 3]);
    const raw = await h.raw();
    expect(raw.rev).toBe(3);
    expect(raw.data.counters.X).toBe(3);
  });

  it("ids come out in order under concurrent dispatch and are never reused", async () => {
    const h = newHarness(COMMANDS);
    const ids = await Promise.all(["a", "b", "c"].map((name) => h.dispatch("addAccount", { name })));
    expect(ids.map((x) => x.id)).toEqual(["ACC-0001", "ACC-0002", "ACC-0003"]);
  });

  it("a DomainError writes nothing, reaches the caller, and does not block the next dispatch", async () => {
    const h = newHarness(COMMANDS);
    await h.dispatch("count", undefined);
    const before = JSON.stringify(await h.raw());
    const results = await Promise.allSettled([h.dispatch("failAfterWriting", undefined), h.dispatch("count", undefined)]);
    expect(results[0]).toMatchObject({ status: "rejected", reason: expect.any(DomainError) });
    expect(results[1]).toMatchObject({ status: "fulfilled", value: 2 });
    const raw = await h.raw();
    expect(raw.rev).toBe(2); // only the successful one was written
    expect(raw.data.counters.X).toBe(2); // 99 never reached storage
    expect(JSON.stringify(raw)).not.toBe(before);
    expect(getDiagnostics()).toEqual([expect.objectContaining({ command: "failAfterWriting", code: "invalid" })]);
  });

  it("a command that changes nothing writes nothing", async () => {
    const h = newHarness(COMMANDS);
    expect(await h.dispatch("noChange", undefined)).toBe("nothing");
    expect((await h.raw()).rev).toBe(0);
    expect(h.commits()).toBe(0);
  });

  it("an unknown command name is refused, including inherited names", async () => {
    const h = newHarness(COMMANDS);
    await expect((h.dispatch as unknown as (n: string, i: unknown) => Promise<unknown>)("nope", {})).rejects.toBeInstanceOf(DomainError);
    await expect((h.dispatch as unknown as (n: string, i: unknown) => Promise<unknown>)("constructor", {})).rejects.toBeInstanceOf(DomainError);
  });

  it("inputs round-trip through JSON before the command sees them", async () => {
    const h = newHarness(COMMANDS);
    const input = { a: 1, s: "x", nested: { list: [1, "b", null, { z: true }] }, when: new Date("2026-11-03T05:00:00.000Z") };
    const seen = (await h.dispatch("echo", input)) as Record<string, unknown>;
    expect(seen).toEqual(JSON.parse(JSON.stringify(input)));
    expect(seen.when).toBe("2026-11-03T05:00:00.000Z"); // a Date arrives as a string, as it would over the wire
    expect(seen).not.toBe(input);
  });

  it("the clock and the actor come from getCtx", async () => {
    const h = newHarness(COMMANDS);
    await h.dispatch("seedOrg", undefined);
    h.setNow("2026-11-04T01:02:03.000Z");
    h.as("ACC-0001", "ORG-0001");
    await h.dispatch("auditNoActor", undefined);
    const raw = await h.raw();
    expect(raw.data.audit[0]).toMatchObject({ at: "2026-11-04T01:02:03.000Z", actor: { accountId: "ACC-0001", orgId: "ORG-0001", orgName: "Platform", orgKind: "platform" } });
  });
});

describe("audit actor handling", () => {
  it("with nobody signed in, a command that names its actor (bootstrap, registration, sign-in) writes a stamped entry", async () => {
    const h = newHarness(COMMANDS);
    await h.dispatch("seedOrg", undefined);
    h.as(null);
    await h.dispatch("auditAs", { accountId: "ACC-0001" });
    const entry = (await h.raw()).data.audit[0];
    expect(entry.actor).toMatchObject({ accountId: "ACC-0001", name: "Asha", orgId: "ORG-0001" }); // first membership, since orgId was null
    expect(entry.action).toBe("auth.signed_in");
  });

  it("a command that audits with nobody signed in and no override is refused and writes nothing", async () => {
    const h = newHarness(COMMANDS);
    await h.dispatch("seedOrg", undefined);
    h.as(null);
    const before = JSON.stringify(await h.raw());
    await expect(h.dispatch("auditNoActor", undefined)).rejects.toMatchObject({ code: "forbidden" });
    expect(JSON.stringify(await h.raw())).toBe(before);
  });
});

describe("audit append-only guard", () => {
  async function withEntry() {
    const h = newHarness(COMMANDS);
    await h.dispatch("seedOrg", undefined);
    await h.dispatch("auditAs", { accountId: "ACC-0001" });
    await h.dispatch("auditAs", { accountId: "ACC-0001" });
    return h;
  }

  it("a command that edits an old audit entry fails and nothing is written", async () => {
    const h = await withEntry();
    const before = JSON.stringify(await h.raw());
    await expect(h.dispatch("tamperFirstAudit", undefined)).rejects.toMatchObject({ code: "unexpected", message: expect.stringContaining("was changed") });
    expect(JSON.stringify(await h.raw())).toBe(before);
    expect(getDiagnostics().map((d) => d.code)).toEqual(["unexpected"]);
  });

  it("a command that removes an audit entry fails and nothing is written", async () => {
    const h = await withEntry();
    const before = JSON.stringify(await h.raw());
    await expect(h.dispatch("dropFirstAudit", undefined)).rejects.toBeInstanceOf(AppError);
    expect(JSON.stringify(await h.raw())).toBe(before);
  });
});

describe("revision guard across two tabs", () => {
  it("the second tab's stale write throws StaleError, the first tab's data is intact, and the second recovers after reload", async () => {
    const name = uniqueDbName();
    const a = newHarness(COMMANDS, { name });
    await a.dispatch("count", undefined); // rev 1, tab A
    openAnotherTab();
    const b = newHarness(COMMANDS, { name });
    await b.storage.load(); // tab B has seen rev 1
    await a.dispatch("addAccount", { name: "From A" }); // rev 2

    const err = await b.dispatch("addAccount", { name: "From B" }).catch((e) => e);
    expect(err).toBeInstanceOf(StaleError);
    const raw = await a.raw();
    expect(raw.rev).toBe(2);
    expect(raw.data.accounts.map((x) => x.name)).toEqual(["From A"]);
    expect(b.state()?.rev).toBe(2); // B reloaded and reported what is stored
    expect(b.state()?.db.accounts).toHaveLength(1);
    expect(getDiagnostics().at(-1)).toMatchObject({ command: "addAccount", code: "stale" });

    // repeating the action now works and builds on A's data
    const r = await b.dispatch("addAccount", { name: "From B" });
    expect(r).toEqual({ id: "ACC-0002" });
    expect((await a.raw()).data.accounts.map((x) => x.name)).toEqual(["From A", "From B"]);
  });
});

describe("storage failures", () => {
  function failingCommit(real: DbStorage, e: unknown): DbStorage {
    return { load: () => real.load(), reload: () => real.reload(), commit: async () => { throw e; } };
  }

  it("QuotaExceededError on commit becomes storage_full with the plan's copy, and nothing is written", async () => {
    const name = uniqueDbName();
    const real = idbStorage(name);
    const h = newHarness(COMMANDS, { name, storage: failingCommit(real, new DOMException("full", "QuotaExceededError")) });
    const err = await h.dispatch("count", undefined).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("storage_full");
    expect(err.message).toBe("This browser has no space left for the prototype. Export a backup from Admin, then remove files you no longer need.");
    expect((await h.raw()).rev).toBe(0);
    expect(h.commits()).toBe(0);
    expect(getDiagnostics()).toEqual([expect.objectContaining({ command: "count", code: "storage_full" })]);
  });

  it("DataCloneError becomes data_clone and anything else becomes unexpected", async () => {
    const name = uniqueDbName();
    const real = idbStorage(name);
    const clone = newHarness(COMMANDS, { name, storage: failingCommit(real, new DOMException("x", "DataCloneError")) });
    await expect(clone.dispatch("count", undefined)).rejects.toMatchObject({ code: "data_clone", message: expect.stringContaining("DATA_CLONE") });
    const other = newHarness(COMMANDS, { name, storage: failingCommit(real, new Error("weird")) });
    await expect(other.dispatch("count", undefined)).rejects.toMatchObject({ code: "unexpected", message: expect.stringContaining("Nothing was saved") });
  });

  it("a command that throws something that is not a DomainError becomes unexpected", async () => {
    const boom: Command<void> = () => { throw new TypeError("bug"); };
    const h = newHarness({ boom });
    await expect(h.dispatch("boom", undefined)).rejects.toMatchObject({ code: "unexpected" });
    expect((await h.raw()).rev).toBe(0);
  });

  it("a load failure surfaces as an error and a later dispatch can retry", async () => {
    let fail = true;
    const name = uniqueDbName();
    const real = idbStorage(name);
    const flaky: DbStorage = { ...real, load: async () => { if (fail) throw new Error("no"); return real.load(); } };
    const h = newHarness(COMMANDS, { name, storage: flaky });
    await expect(h.dispatch("count", undefined)).rejects.toBeInstanceOf(AppError);
    fail = false;
    expect(await h.dispatch("count", undefined)).toBe(1);
  });
});

describe("dispatcher with the mirror", () => {
  it("builds on getBase when it is given, and uses the dispatcher's own state otherwise", async () => {
    const name = uniqueDbName();
    const storage = idbStorage(name);
    const seen: number[] = [];
    let mirror = await storage.load();
    const d = createDispatcher({
      storage, commands: { count }, getBase: () => mirror, getCtx: () => ({ now: FIXED_NOW, actor: null }),
      onCommitted: (db, rev) => { mirror = { db, rev }; seen.push(rev); }
    });
    await d("count", undefined);
    await d("count", undefined);
    expect(seen).toEqual([1, 2]);
    expect(mirror.db.counters.X).toBe(2);
  });
});

describe("app store", () => {
  it("starts loading with no database and no session read, without touching browser storage", () => {
    const s = useApp.getState();
    expect(s.status).toBe("loading");
    expect(s.db).toBeNull();
    expect(s.sessionStatus).toBe("unknown");
    useApp.getState().setLoaded(emptyDb(FIXED_NOW), 3);
    expect(useApp.getState()).toMatchObject({ status: "ready", rev: 3 });
    useApp.getState().setError({ code: "close_other_tabs", message: "x" });
    expect(useApp.getState().status).toBe("error");
  });
});

describe("loadDb shares state with later commits", () => {
  it("a later loadDb of the same name returns what was committed, not the first snapshot", async () => {
    const name = uniqueDbName();
    const h = newHarness(COMMANDS, { name });
    await h.dispatch("count", undefined);
    expect((await loadDb({ name })).rev).toBe(1);
  });
});
