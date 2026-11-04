import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { StaleError } from "../lib/domain/errors";
import { emptyDb } from "../lib/domain/schema";
import type { Db } from "../lib/domain/types";
import type { DbState, DbStorage } from "../lib/client/idb";
import { hashPasscode } from "../lib/core/passcode";
import { dispatchCommand, finishUpload, openBlob, signIn, uploadChunk, type Backend } from "../lib/server/backend";
import { assertMayReadBlob } from "../lib/server/blobAccess";
import { CHUNK_BYTES, MAX_CHUNK_BYTES, memoryBlobStore } from "../lib/server/blobStore";
import { memoryLimiter } from "../lib/server/rateLimit";
import { facilityInput, fileInput, firmInput } from "./helpers";

const NOW = "2026-11-04T10:00:00.000Z";
const SECRET = "s".repeat(40);
const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");

function memory(): DbStorage & { state: DbState } {
  const s = { state: { db: emptyDb(NOW), rev: 0 } as DbState };
  return Object.assign(s, {
    async load() { return s.state; },
    async reload() { return s.state; },
    async commit(baseRev: number, next: Db) {
      if (baseRev !== s.state.rev) throw new StaleError();
      s.state = { db: next, rev: baseRev + 1 };
      return s.state.rev;
    }
  });
}

function backend(over: Partial<Backend> = {}): Backend {
  return { storage: memory(), secret: SECRET, setupToken: "code-1234", now: () => NOW, blobs: memoryBlobStore(), ...over };
}

describe("file store", () => {
  it("keeps a file whose pieces hash to the fingerprint, and serves the pieces back in order", async () => {
    const b = backend();
    const bytes = new Uint8Array(CHUNK_BYTES + 1000).map((_, i) => i % 251);
    const h = sha(bytes);
    await uploadChunk(b, null, "1.1.1.1", h, 0, bytes.subarray(0, CHUNK_BYTES));
    await uploadChunk(b, null, "1.1.1.1", h, 1, bytes.subarray(CHUNK_BYTES));
    const meta = await finishUpload(b, h, { mime: "application/pdf", size: bytes.length, parts: 2 });
    expect(meta.size).toBe(bytes.length);
    const a = await b.blobs!.chunk(h, 0);
    const c = await b.blobs!.chunk(h, 1);
    expect(Buffer.concat([a!, c!]).equals(Buffer.from(bytes))).toBe(true);
  });
  it("refuses bytes that do not match the claimed fingerprint, and keeps nothing", async () => {
    const b = backend();
    const real = new TextEncoder().encode("the real file");
    const h = sha(real);
    await uploadChunk(b, null, "ip", h, 0, new TextEncoder().encode("something else"));
    await expect(finishUpload(b, h, { mime: "text/plain", size: 14, parts: 1 })).rejects.toMatchObject({ code: "invalid" });
    expect(await b.blobs!.meta(h)).toBeNull();
  });
  it("refuses a missing piece, a wrong size, a bad fingerprint and bad piece numbers", async () => {
    const b = backend();
    const data = new TextEncoder().encode("hello");
    const h = sha(data);
    await uploadChunk(b, null, "ip", h, 0, data);
    await expect(finishUpload(b, h, { mime: "text/plain", size: 5, parts: 2 })).rejects.toMatchObject({ code: "invalid" });
    await expect(finishUpload(b, h, { mime: "text/plain", size: 6, parts: 1 })).rejects.toMatchObject({ code: "invalid" });
    await expect(finishUpload(b, "nothex", { size: 5, parts: 1 })).rejects.toMatchObject({ code: "invalid" });
    await expect(uploadChunk(b, null, "ip", h, -1, data)).rejects.toMatchObject({ code: "invalid" });
    await expect(uploadChunk(b, null, "ip", h, 99, data)).rejects.toMatchObject({ code: "invalid" });
    await expect(uploadChunk(b, null, "ip", h, 0, new Uint8Array(0))).rejects.toMatchObject({ code: "invalid" });
    await expect(uploadChunk(b, null, "ip", h, 0, new Uint8Array(MAX_CHUNK_BYTES + 1))).rejects.toMatchObject({ code: "invalid" });
    await expect(uploadChunk(b, null, "ip", "../etc/passwd", 0, data)).rejects.toMatchObject({ code: "invalid" });
  });
  it("is closed when the server has no file storage", async () => {
    const b = backend({ blobs: undefined });
    await expect(uploadChunk(b, null, "ip", sha("x"), 0, new Uint8Array([1]))).rejects.toMatchObject({ code: "forbidden" });
  });
  it("limits anonymous uploads per address", async () => {
    const b = backend({ limiter: memoryLimiter() });
    const data = new Uint8Array([1, 2, 3]);
    const h = sha(data);
    for (let i = 0; i < 150; i++) await uploadChunk(b, null, "9.9.9.9", h, 0, data);
    await expect(uploadChunk(b, null, "9.9.9.9", h, 0, data)).rejects.toMatchObject({ code: "forbidden" });
    await uploadChunk(b, null, "8.8.8.8", h, 0, data); // another address is unaffected
  });
});

describe("rate limits", () => {
  async function withAdmin() {
    const b = backend({ limiter: memoryLimiter() });
    const passcode = await hashPasscode("correct horse", 1000);
    await dispatchCommand(b, null, "bootstrapPlatform", { name: "Asha", email: "asha@example.com", passcode, orgName: "ASTRA", setupToken: "code-1234" });
    return b;
  }
  it("locks an account after 8 wrong passcodes, even for the right one, and only that account", async () => {
    const b = await withAdmin();
    for (let i = 0; i < 8; i++) await expect(signIn(b, "asha@example.com", "wrong wrong", `ip-${i}`)).rejects.toMatchObject({ message: "Email or passcode does not match." });
    await expect(signIn(b, "asha@example.com", "correct horse", "fresh-ip")).rejects.toMatchObject({ code: "forbidden", message: expect.stringMatching(/Too many attempts/) });
  });
  it("lets a right passcode in while the failures are under the limit", async () => {
    const b = await withAdmin();
    for (let i = 0; i < 3; i++) await signIn(b, "asha@example.com", "wrong wrong", "ip").catch(() => undefined);
    await expect(signIn(b, "asha@example.com", "correct horse", "ip")).resolves.toBeTruthy();
  });
  it("slows down one address trying many accounts", async () => {
    const b = await withAdmin();
    for (let i = 0; i < 30; i++) await signIn(b, `nobody${i}@example.com`, "wrong wrong", "same-ip").catch(() => undefined);
    await expect(signIn(b, "asha@example.com", "correct horse", "same-ip")).rejects.toMatchObject({ message: expect.stringMatching(/Too many attempts/) });
  });
  it("stops guessing the set-up code after 10 misses", async () => {
    const b = backend({ limiter: memoryLimiter(), setupToken: "right-code-9" });
    const input = async (t: string) => ({ name: "Eve", email: "eve@example.com", passcode: await hashPasscode("long enough one", 1000), orgName: "P", setupToken: t });
    for (let i = 0; i < 10; i++) await expect(dispatchCommand(b, null, "bootstrapPlatform", await input(`guess-${i}`), "ip")).rejects.toMatchObject({ message: "The set-up code does not match." });
    await expect(dispatchCommand(b, null, "bootstrapPlatform", await input("right-code-9"), "ip")).rejects.toMatchObject({ message: expect.stringMatching(/Too many attempts/) });
    await expect(dispatchCommand(b, null, "bootstrapPlatform", await input("right-code-9"), "other-ip")).resolves.toBeTruthy();
  });
  it("limits what a signed-out address can do", async () => {
    const b = backend({ limiter: memoryLimiter() });
    for (let i = 0; i < 120; i++) await dispatchCommand(b, null, "recordSignOut", undefined, "ip");
    await expect(dispatchCommand(b, null, "recordSignOut", undefined, "ip")).rejects.toMatchObject({ code: "forbidden" });
  });
  it("memory limiter starts a new window after the old one ends", async () => {
    let t = 0;
    const l = memoryLimiter(() => t);
    expect(await l.hit("k", 10)).toBe(1);
    expect(await l.hit("k", 10)).toBe(2);
    expect(await l.count("k", 10)).toBe(2);
    t = 11_000;
    expect(await l.count("k", 10)).toBe(0);
    expect(await l.hit("k", 10)).toBe(1);
  });
});

describe("who may read a file", () => {
  async function world() {
    const b = backend();
    const store = b.storage as ReturnType<typeof memory>;
    const pass = await hashPasscode("long enough one", 1000);
    const boot = await dispatchCommand(b, null, "bootstrapPlatform", { name: "Asha", email: "asha@example.com", passcode: pass, orgName: "ASTRA", setupToken: "code-1234" });
    const admin = boot.issued!.actor;
    const evA = await fileInput("pan-a.pdf", "firm A pan");
    const evB = await fileInput("pan-b.pdf", "firm B pan");
    const a = await dispatchCommand(b, null, "registerFirm", await firmInput({ email: "a@example.test", name: "Alpha", pan: "ABCDE1234F", evidence: [{ file: evA, docType: "pan" }] }));
    const bb = await dispatchCommand(b, null, "registerFirm", await firmInput({ email: "b@example.test", name: "Beta", pan: "PQRST6789U", evidence: [{ file: evB, docType: "pan" }] }));
    const f = await dispatchCommand(b, null, "registerFacility", await facilityInput({ email: "f@example.test", name: "Range" }));
    const db = () => store.state.db;
    const docA = db().firmDocuments.find((d) => d.file.sha256 === evA.sha256)!;
    return { b, db, admin, evA, evB, docA, alpha: a.issued!.actor, beta: bb.issued!.actor, facility: f.issued!.actor };
  }

  it("a firm member reads the firm's own file, another firm does not", async () => {
    const w = await world();
    expect(() => assertMayReadBlob(w.db(), w.alpha, w.evA.sha256, null)).not.toThrow();
    expect(() => assertMayReadBlob(w.db(), w.beta, w.evA.sha256, null)).toThrow(/does not exist/);
  });
  it("a signed-out visitor reads nothing", async () => {
    const w = await world();
    expect(() => assertMayReadBlob(w.db(), null, w.evA.sha256, null)).toThrow(/Sign in/);
  });
  it("a fingerprint nobody stored is not found, for anyone", async () => {
    const w = await world();
    expect(() => assertMayReadBlob(w.db(), w.alpha, sha("never stored"), null)).toThrow(/does not exist/);
    expect(() => assertMayReadBlob(w.db(), w.admin, sha("never stored"), null)).toThrow(/does not exist/);
  });
  it("a platform admin reads registration evidence only with its context, the same answer logFileAccess gives", async () => {
    const w = await world();
    expect(() => assertMayReadBlob(w.db(), w.admin, w.evA.sha256, null)).toThrow(/does not exist/);
    const ctx = { kind: "registration_evidence", id: w.docA.id } as const;
    expect(() => assertMayReadBlob(w.db(), w.admin, w.evA.sha256, ctx)).not.toThrow();
    // the wrong fingerprint for that document, another firm, and a facility are all refused
    expect(() => assertMayReadBlob(w.db(), w.admin, w.evB.sha256, ctx)).toThrow();
    expect(() => assertMayReadBlob(w.db(), w.beta, w.evA.sha256, ctx)).toThrow();
    expect(() => assertMayReadBlob(w.db(), w.facility, w.evA.sha256, ctx)).toThrow();
    expect(() => assertMayReadBlob(w.db(), w.alpha, w.evA.sha256, ctx)).not.toThrow();
  });
  it("openBlob checks access before it looks for the bytes, and a stale session is signed out", async () => {
    const w = await world();
    await uploadChunk(w.b, null, "ip", w.evA.sha256, 0, new TextEncoder().encode("firm A pan"));
    await finishUpload(w.b, w.evA.sha256, { mime: "application/pdf", size: 10, parts: 1 });
    await expect(openBlob(w.b, w.alpha, w.evA.sha256, null)).resolves.toMatchObject({ meta: { size: 10 } });
    await expect(openBlob(w.b, w.beta, w.evA.sha256, null)).rejects.toMatchObject({ code: "not_found" });
    await expect(openBlob(w.b, null, w.evA.sha256, null)).rejects.toMatchObject({ code: "forbidden" });
    await expect(openBlob(w.b, { accountId: "ACC-9999", orgId: null }, w.evA.sha256, null)).rejects.toMatchObject({ code: "forbidden" });
  });
  it("reports a stored reference whose bytes never arrived as not found", async () => {
    const w = await world();
    await expect(openBlob(w.b, w.alpha, w.evA.sha256, null)).rejects.toMatchObject({ code: "not_found" });
  });
});
