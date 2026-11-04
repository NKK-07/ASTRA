import { describe, expect, it } from "vitest";
import { StaleError } from "../lib/domain/errors";
import { emptyDb } from "../lib/domain/schema";
import type { Db } from "../lib/domain/types";
import type { DbState, DbStorage } from "../lib/client/idb";
import { hashPasscode } from "../lib/core/passcode";
import { chooseOrganisation, clientDb, dispatchCommand, readState, signIn, type Backend } from "../lib/server/backend";
import { platformIsSetUp } from "../lib/domain/views/session";
import { readSession, sessionFromCookieHeader, signSession, SESSION_COOKIE } from "../lib/server/sessionToken";

const SECRET = "x".repeat(40);
const NOW = "2026-11-04T10:00:00.000Z";

function memory(): DbStorage & { state: DbState; failNext: number } {
  const s = { state: { db: emptyDb(NOW), rev: 0 } as DbState, failNext: 0 };
  return Object.assign(s, {
    async load() { return s.state; },
    async reload() { return s.state; },
    async commit(baseRev: number, next: Db) {
      if (s.failNext > 0) { s.failNext--; s.state = { db: s.state.db, rev: s.state.rev + 1 }; throw new StaleError(); }
      if (baseRev !== s.state.rev) throw new StaleError();
      s.state = { db: next, rev: baseRev + 1 };
      return s.state.rev;
    }
  });
}

async function setup() {
  const storage = memory();
  const b: Backend = { storage, secret: SECRET, setupToken: "open-sesame-123", now: () => NOW };
  const passcode = await hashPasscode("correct horse", 1000);
  const out = await dispatchCommand(b, null, "bootstrapPlatform", { name: "Asha Admin", email: "Asha@Example.com", passcode, orgName: "ASTRA", setupToken: "open-sesame-123" });
  return { b, storage, adminId: (out.result as { accountId: string }).accountId, orgId: (out.result as { orgId: string }).orgId };
}

describe("session token", () => {
  const actor = { accountId: "ACC-0001", orgId: "ORG-0001" };
  it("round-trips, and rejects a forged, tampered or expired token", () => {
    const t = signSession(actor, SECRET, 1_000_000);
    expect(readSession(t, SECRET, 1_000_000)).toEqual(actor);
    expect(readSession(t, "y".repeat(40), 1_000_000)).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ a: "ACC-0002", o: null, e: 9_999_999_999 })).toString("base64url");
    expect(readSession(`${forged}.${sig}`, SECRET, 1_000_000)).toBeNull();
    expect(readSession(`${body}.`, SECRET)).toBeNull();
    expect(readSession(t, SECRET, 1_000_000 + 13 * 3600 * 1000)).toBeNull();
    expect(readSession("garbage", SECRET)).toBeNull();
  });
  it("is found in a cookie header among others", () => {
    const t = signSession(actor, SECRET);
    expect(sessionFromCookieHeader(`a=1; ${SESSION_COOKIE}=${t}; b=2`, SECRET)).toEqual(actor);
    expect(sessionFromCookieHeader("a=1", SECRET)).toBeNull();
  });
});

describe("sign-in", () => {
  it("accepts the right passcode (email case ignored) and records the sign-in", async () => {
    const { b, storage, adminId, orgId } = await setup();
    const r = await signIn(b, " ASHA@example.com ", "correct horse");
    expect(r.actor).toEqual({ accountId: adminId, orgId });
    expect(readSession(r.token, SECRET)).toEqual(r.actor);
    expect(storage.state.db.audit.some((a) => a.action === "auth.signed_in")).toBe(true);
  });
  it("gives one message for a wrong passcode and an unknown email, and writes nothing", async () => {
    const { b, storage } = await setup();
    const rev = storage.state.rev;
    const wrong = await signIn(b, "asha@example.com", "nope nope nope").catch((e) => e);
    const unknown = await signIn(b, "nobody@example.com", "correct horse").catch((e) => e);
    expect(wrong.message).toBe(unknown.message);
    expect(wrong.code).toBe("forbidden");
    expect(storage.state.rev).toBe(rev);
  });
  it("refuses a missing or oversized email or passcode", async () => {
    const { b } = await setup();
    for (const [e, p] of [[undefined, "x"], ["a@b.co", undefined], ["", ""], ["a".repeat(300) + "@b.co", "x"]]) {
      await expect(signIn(b, e, p)).rejects.toMatchObject({ code: "invalid" });
    }
  });
});

describe("dispatch", () => {
  it("does not let a request record a sign-in for anyone", async () => {
    const { b, adminId } = await setup();
    await expect(dispatchCommand(b, null, "recordSignIn", { accountId: adminId, orgId: null })).rejects.toMatchObject({ code: "forbidden" });
  });
  it("refuses an unknown command, including inherited names", async () => {
    const { b } = await setup();
    for (const n of ["nope", "constructor", "__proto__", "toString"]) await expect(dispatchCommand(b, null, n, {})).rejects.toMatchObject({ code: "invalid" });
  });
  it("runs as the session's person, not as anyone the input names", async () => {
    const { b, storage, adminId, orgId } = await setup();
    await dispatchCommand(b, { accountId: adminId, orgId }, "recordSignOut", undefined);
    const last = storage.state.db.audit[storage.state.db.audit.length - 1];
    expect(last.action).toBe("auth.signed_out");
    expect(last.actor?.accountId).toBe(adminId);
  });
  it("refuses a session whose account no longer exists", async () => {
    const { b } = await setup();
    await expect(dispatchCommand(b, { accountId: "ACC-9999", orgId: null }, "recordSignOut", undefined)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("repeats the command on the latest document after a lost race", async () => {
    const { b, storage, adminId, orgId } = await setup();
    storage.failNext = 2;
    const before = storage.state.rev;
    await dispatchCommand(b, { accountId: adminId, orgId }, "recordSignOut", undefined);
    expect(storage.state.rev).toBeGreaterThan(before);
    expect(storage.state.db.audit.filter((a) => a.action === "auth.signed_out")).toHaveLength(1);
  });
  it("gives up with a plain message when it keeps losing", async () => {
    const { b, storage, adminId, orgId } = await setup();
    storage.failNext = 99;
    await expect(dispatchCommand(b, { accountId: adminId, orgId }, "recordSignOut", undefined)).rejects.toMatchObject({ code: "unexpected" });
  });
  it("changes a passcode only when the current one is typed correctly", async () => {
    const { b, storage, adminId, orgId } = await setup();
    const actor = { accountId: adminId, orgId };
    const next = await hashPasscode("a brand new one", 1000);
    await expect(dispatchCommand(b, actor, "changePasscode", { currentPasscode: "wrong wrong", passcode: next })).rejects.toMatchObject({ code: "forbidden" });
    await expect(dispatchCommand(b, null, "changePasscode", { currentPasscode: "correct horse", passcode: next })).rejects.toMatchObject({ code: "forbidden" });
    await dispatchCommand(b, actor, "changePasscode", { currentPasscode: "correct horse", passcode: next });
    expect(storage.state.db.accounts[0].passcode.hashB64).toBe(next.hashB64);
    await expect(signIn(b, "asha@example.com", "correct horse")).rejects.toMatchObject({ code: "forbidden" });
    await expect(signIn(b, "asha@example.com", "a brand new one")).resolves.toBeTruthy();
  });
});

describe("what the browser receives", () => {
  it("never includes a passcode hash, signed in or out", async () => {
    const { b, storage, adminId, orgId } = await setup();
    const hash = storage.state.db.accounts[0].passcode.hashB64;
    const inn = await readState(b, { accountId: adminId, orgId });
    const out = await readState(b, null);
    expect(JSON.stringify(inn)).not.toContain(hash);
    expect(JSON.stringify(out)).not.toContain(hash);
    expect(inn.db.accounts).toHaveLength(1);
    expect(inn.session).toEqual({ accountId: adminId, orgId });
  });
  it("shows a signed-out visitor no accounts, memberships or audit, and says whether the platform is set up", async () => {
    const { b } = await setup();
    const out = await readState(b, null);
    expect(out.db.accounts).toEqual([]);
    expect(out.db.memberships).toHaveLength(1); // one empty platform_admin grant, so the public pages know the platform is set up
    expect(out.db.memberships[0].accountId).toBe("");
    expect(out.db.memberships[0].grants[0].grantedBy.name).toBe("");
    expect(platformIsSetUp(out.db)).toBe(true);
    expect(out.db.audit).toEqual([]);
    expect(out.platformReady).toBe(true);
    const fresh = await readState({ ...b, storage: memory() }, null);
    expect(fresh.platformReady).toBe(false);
    expect(platformIsSetUp(fresh.db)).toBe(false);
  });
  it("treats a session for a missing account as signed out", async () => {
    const { b } = await setup();
    const r = await readState(b, { accountId: "ACC-9999", orgId: null });
    expect(r.session).toBeNull();
    expect(r.db.accounts).toEqual([]);
  });
  it("leaves the stored document untouched", async () => {
    const { storage, adminId, orgId } = await setup();
    const before = storage.state.db.accounts[0].passcode.hashB64;
    clientDb(storage.state.db, { accountId: adminId, orgId });
    expect(storage.state.db.accounts[0].passcode.hashB64).toBe(before);
  });
});

describe("choosing an organisation", () => {
  it("only for an organisation the account belongs to", async () => {
    const { b, adminId, orgId } = await setup();
    const actor = { accountId: adminId, orgId: null };
    const ok = await chooseOrganisation(b, actor, orgId);
    expect(readSession(ok.token, SECRET)).toEqual({ accountId: adminId, orgId });
    await expect(chooseOrganisation(b, actor, "ORG-9999")).rejects.toMatchObject({ code: "invalid" });
    await expect(chooseOrganisation(b, null, orgId)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("first-time set-up", () => {
  const input = async (token?: unknown) => ({ name: "Eve", email: "eve@example.com", passcode: await hashPasscode("long enough one", 1000), orgName: "Platform", setupToken: token });
  it("is closed when no set-up code is configured", async () => {
    const b: Backend = { storage: memory(), secret: SECRET, now: () => NOW };
    await expect(dispatchCommand(b, null, "bootstrapPlatform", await input("anything"))).rejects.toMatchObject({ code: "forbidden" });
    expect((await b.storage.load()).db.accounts).toEqual([]);
  });
  it("needs the right code, and creates nothing for a wrong or missing one", async () => {
    const b: Backend = { storage: memory(), secret: SECRET, setupToken: "right-code-123", now: () => NOW };
    for (const t of [undefined, "", "wrong", 12345, "right-code-1234"]) {
      await expect(dispatchCommand(b, null, "bootstrapPlatform", await input(t))).rejects.toMatchObject({ code: "forbidden" });
    }
    expect((await b.storage.load()).db.accounts).toEqual([]);
  });
  it("with the right code creates the admin, signs them in and records it", async () => {
    const b: Backend = { storage: memory(), secret: SECRET, setupToken: "right-code-123", now: () => NOW };
    const out = await dispatchCommand(b, null, "bootstrapPlatform", await input("right-code-123"));
    const { accountId, orgId } = out.result as { accountId: string; orgId: string };
    expect(out.issued?.actor).toEqual({ accountId, orgId });
    expect(readSession(out.issued!.token, SECRET)).toEqual({ accountId, orgId });
    const db = (await b.storage.load()).db;
    expect(db.audit.map((a) => a.action)).toEqual(expect.arrayContaining(["platform.bootstrapped", "auth.signed_in"]));
    expect(JSON.stringify(db)).not.toContain("right-code-123");
  });
  it("cannot be used a second time", async () => {
    const { b } = await setup();
    await expect(dispatchCommand(b, null, "bootstrapPlatform", await input("open-sesame-123"))).rejects.toMatchObject({ code: "conflict" });
  });
  it("a plain command starts no session", async () => {
    const { b, adminId, orgId } = await setup();
    const out = await dispatchCommand(b, { accountId: adminId, orgId }, "recordSignOut", undefined);
    expect(out.issued).toBeNull();
  });
});
