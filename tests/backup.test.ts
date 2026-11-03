import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/core/sha256";
import {
  base64Pieces, createBackup, decodeBase64, estimateBackup, importBackup, parseBackup, type BackupFile
} from "@/lib/client/backup";
import { getBytes, putBytes } from "@/lib/client/blobs";
import { __resetLoaderForTests, loadDb } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { Command } from "@/lib/domain/commands/types";
import { auditText } from "@/lib/domain/audit";
import { auditExtends } from "@/lib/domain/backupImport";
import { nextId } from "@/lib/domain/ids";
import type { ActorRef } from "@/lib/domain/stamp";
import type { Db } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { bootstrapAdmin, newHarness, quickHash, uniqueDbName } from "./helpers";

afterEach(() => __resetLoaderForTests());

// Test-only: records a firm document so the database refers to a stored file.
const attachDoc: Command<{ sha256: string; name: string; size: number; mime: string }, string> = (d, ctx, i) => {
  const id = nextId(d, "DOC");
  d.firmDocuments.push({
    id, firmId: "ORG-0001", type: "other", title: i.name, archived: false, createdAt: ctx.now,
    createdBy: { accountId: "ACC-0001", name: "Admin One", orgId: "ORG-0001", orgName: "Platform (MoD)", orgKind: "platform", roles: ["platform_admin"] },
    file: { sha256: i.sha256, name: i.name, size: i.size, mime: i.mime, declaredUnclassified: { accountId: "ACC-0001", at: ctx.now } }
  });
  return id;
};
const COMMANDS_PLUS = { ...COMMANDS, attachDoc };

/** A source browser with an admin, one account more, and one stored file the data refers to. */
async function source(bytes: Uint8Array = new TextEncoder().encode("%PDF-1.7 sample"), mime = "application/pdf") {
  const h = newHarness(COMMANDS_PLUS);
  const admin = await bootstrapAdmin(h);
  await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.com", role: "platform_admin", passcode: await quickHash("initial-passcode") });
  const { sha256, size } = await putBytes(bytes, mime, { name: h.name });
  await h.dispatch("attachDoc", { sha256, name: "doc.pdf", size, mime });
  return { h, admin, sha256, size, state: () => h.state()! };
}

async function emptyTarget(opts: { targetVersion?: number; migrations?: Record<number, (d: unknown) => unknown> } = {}) {
  const name = uniqueDbName();
  await loadDb({ name, ...opts });
  return { name, actor: null as ActorRef | null, ...opts };
}
async function rawOf(name: string) {
  const c = await openDB(name);
  const rec = (await c.get("meta", "db")) as { rev: number; schemaVersion: number; data: Db } | undefined;
  const blobKeys = await c.getAllKeys("blobs");
  c.close();
  return { rec, blobKeys };
}

describe("backup export and import", () => {
  it("round-trips accounts, organisations and a stored file with the same SHA-256", async () => {
    const s = await source();
    const made = await createBackup(s.state(), { name: s.h.name });
    expect(made.files).toBe(1);
    expect(made.missing).toEqual([]);
    expect(made.blob.type).toBe("application/json");

    const target = await emptyTarget();
    const r = await importBackup(made.blob, target);
    expect(r.files).toBe(1);
    expect(r.rev).toBe(1); // empty target was revision 0

    const { rec, blobKeys } = await rawOf(target.name);
    expect(rec!.rev).toBe(1);
    expect(rec!.data.accounts.map((a) => a.email)).toEqual(["admin1@example.com", "admin2@example.com"]);
    expect(rec!.data.orgs.map((o) => o.name)).toEqual(["Platform (MoD)"]);
    expect(rec!.data.meta.instanceId).toBe(s.state().db.meta.instanceId);
    expect(blobKeys).toEqual([s.sha256]);
    const back = await getBytes(s.sha256, { name: target.name });
    expect(await sha256Hex(back!)).toBe(s.sha256);
    expect(validateDb(rec!.data)).toEqual([]);
  });

  it("replaces everything already in the target, including its files", async () => {
    const s = await source();
    const made = await createBackup(s.state(), { name: s.h.name });
    const target = await emptyTarget();
    await putBytes(new TextEncoder().encode("old file"), "text/plain", { name: target.name });
    await importBackup(made.blob, target);
    expect((await rawOf(target.name)).blobKeys).toEqual([s.sha256]);
  });

  it("a file whose bytes were altered refuses everything and changes nothing", async () => {
    const s = await source();
    const made = await createBackup(s.state(), { name: s.h.name });
    const file = JSON.parse(await made.blob.text()) as BackupFile;
    const b64 = file.blobs[0].base64;
    file.blobs[0].base64 = (b64[0] === "A" ? "B" : "A") + b64.slice(1);

    const target = await emptyTarget();
    const before = JSON.stringify(await rawOf(target.name));
    await expect(importBackup(JSON.stringify(file), target)).rejects.toMatchObject({ message: "The backup file is damaged: 1 file does not match. Nothing was changed." });
    expect(JSON.stringify(await rawOf(target.name))).toBe(before);
  });

  it("refuses counters that are behind an ID in use", async () => {
    const s = await source();
    const file = JSON.parse(await (await createBackup(s.state(), { name: s.h.name })).blob.text()) as BackupFile;
    file.db.counters.ACC = 0;
    const target = await emptyTarget();
    await expect(importBackup(JSON.stringify(file), target)).rejects.toThrow(/Counter ACC is 0/);
    expect((await rawOf(target.name)).rec!.data.accounts).toEqual([]);
  });

  it("refuses a hostile passcode iteration count (1e9)", async () => {
    const s = await source();
    const file = JSON.parse(await (await createBackup(s.state(), { name: s.h.name })).blob.text()) as BackupFile;
    file.db.accounts[0].passcode.iterations = 1e9;
    const target = await emptyTarget();
    await expect(importBackup(JSON.stringify(file), target)).rejects.toThrow(/iterations/);
    expect((await rawOf(target.name)).rec!.data.accounts).toEqual([]);
  });

  it("migrates an older schema version and refuses a newer one", async () => {
    const s = await source();
    const file = JSON.parse(await (await createBackup(s.state(), { name: s.h.name })).blob.text()) as BackupFile;
    expect(file.schemaVersion).toBe(1);

    const target = await emptyTarget({ targetVersion: 2, migrations: { 2: (d) => ({ ...(d as object) }) } });
    const r = await importBackup(JSON.stringify(file), target);
    expect(r.schemaVersion).toBe(1);
    const rec = (await rawOf(target.name)).rec!;
    expect(rec.schemaVersion).toBe(2);
    expect(rec.data.accounts).toHaveLength(2);

    const newer = await emptyTarget();
    await expect(importBackup(JSON.stringify({ ...file, schemaVersion: 99 }), newer)).rejects.toThrow(/newer version/);
    expect((await rawOf(newer.name)).rec!.data.accounts).toEqual([]);
  });

  it("refuses text that is not a backup", async () => {
    await expect(parseBackup("not json")).rejects.toThrow(/not an AstraTest Bharat backup/);
    await expect(parseBackup(JSON.stringify({ format: "something-else" }))).rejects.toThrow(/not an AstraTest Bharat backup/);
    await expect(parseBackup(JSON.stringify({ format: "astratest-backup", formatVersion: 7 }))).rejects.toThrow(/not supported/);
  });

  it("a 30 MB file survives chunked base64 and comes back with the same SHA-256", async () => {
    const big = new Uint8Array(30 * 1024 * 1024);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31 + (i >> 8)) & 255;
    const s = await source(big, "application/octet-stream");
    const made = await createBackup(s.state(), { name: s.h.name });
    expect(made.bytes).toBeGreaterThan(40 * 1024 * 1024);
    const target = await emptyTarget();
    await importBackup(made.blob, target);
    const back = await getBytes(s.sha256, { name: target.name });
    expect(back!.byteLength).toBe(big.length);
    expect(await sha256Hex(back!)).toBe(s.sha256);
  }, 60_000);

  it("reports files the database refers to but the browser no longer holds, and still backs up the rest", async () => {
    const h = newHarness(COMMANDS_PLUS);
    await bootstrapAdmin(h);
    await h.dispatch("attachDoc", { sha256: "9".repeat(64), name: "gone.pdf", size: 10, mime: "application/pdf" });
    const made = await createBackup(h.state()!, { name: h.name });
    expect(made.files).toBe(0);
    expect(made.missing).toEqual(["gone.pdf"]);
    const file = JSON.parse(await made.blob.text()) as BackupFile;
    expect(file.blobs).toEqual([]);
    expect(file.db.firmDocuments).toHaveLength(1);
  });

  it("estimates the size before building", async () => {
    const s = await source();
    const e = estimateBackup(s.state().db);
    expect(e.files).toBe(1);
    expect(e.fileBytes).toBe(s.size);
    expect(e.large).toBe(false);
    const made = await createBackup(s.state(), { name: s.h.name });
    expect(Math.abs(e.projectedBytes - made.bytes)).toBeLessThan(2000);
  });
});

describe("restore authorisation, recovery copy and audit (review S2 and S3)", () => {
  const snapshotsOf = async (name: string) => { const c = await openDB(name); const all = await c.getAll("snapshots"); c.close(); return all as Array<{ reason: string; data: Db }>; };

  /** A browser that already holds an admin and some history. */
  async function populated() {
    const h = newHarness(COMMANDS_PLUS);
    const admin = await bootstrapAdmin(h);
    await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.com", role: "mod_oversight", passcode: await quickHash("initial-one") });
    return { h, admin, name: h.name };
  }
  const blobOf = async (s: Awaited<ReturnType<typeof source>>) => (await createBackup(s.state(), { name: s.h.name })).blob;

  it("an empty browser may restore with no account, and the entry says so", async () => {
    const s = await source();
    const target = await emptyTarget();
    const r = await importBackup(await blobOf(s), target);
    const last = r.db.audit.at(-1)!;
    expect(last).toMatchObject({
      action: "backup.imported", actor: null,
      params: { files: 1, note: "restored on an empty browser", auditBefore: 0, lastSeqBefore: 0, auditAfter: s.state().db.audit.length }
    });
    expect(last.seq).toBe(s.state().db.audit.length + 1);
    expect(validateDb(r.db)).toEqual([]);
  });

  it("refuses a signed-out restore into a browser that already has accounts, and changes nothing", async () => {
    const s = await source();
    const t = await populated();
    const before = JSON.stringify(await rawOf(t.name));
    await expect(importBackup(await blobOf(s), { name: t.name, actor: null })).rejects.toMatchObject({ code: "forbidden" });
    expect(JSON.stringify(await rawOf(t.name))).toBe(before);
    expect(await snapshotsOf(t.name)).toEqual([]);
  });

  it("refuses an actor who is not a platform admin, or who names the wrong organisation", async () => {
    const s = await source();
    const t = await populated();
    const before = JSON.stringify(await rawOf(t.name));
    const oversight = t.h.state()!.db.accounts.find((a) => a.email === "mod1@example.com")!;
    const blob = await blobOf(s);
    await expect(importBackup(blob, { name: t.name, actor: { accountId: oversight.id, orgId: t.admin.orgId } })).rejects.toMatchObject({ code: "forbidden" });
    await expect(importBackup(blob, { name: t.name, actor: { accountId: t.admin.accountId, orgId: "ORG-0099" } })).rejects.toMatchObject({ code: "forbidden" });
    await expect(importBackup(blob, { name: t.name, actor: { accountId: "ACC-0099", orgId: t.admin.orgId } })).rejects.toMatchObject({ code: "forbidden" });
    expect(JSON.stringify(await rawOf(t.name))).toBe(before);
  });

  it("lets a platform admin restore, keeps a pre-import recovery copy and records who did it", async () => {
    const s = await source();
    const t = await populated();
    const old = (await rawOf(t.name)).rec!;
    const r = await importBackup(await blobOf(s), { name: t.name, actor: t.admin });
    const snaps = await snapshotsOf(t.name);
    expect(snaps).toHaveLength(1);
    expect(snaps[0].reason).toBe("pre-import");
    expect(snaps[0].data).toEqual(old.data);
    expect(r.rev).toBe(old.rev + 1);
    expect(r.db.audit.at(-1)).toMatchObject({
      action: "backup.imported_history_changed", actor: { accountId: t.admin.accountId, name: "Admin One" },
      params: { by: "Admin One", auditBefore: old.data.audit.length, lastSeqBefore: old.data.audit.at(-1)!.seq, auditAfter: s.state().db.audit.length }
    });
  });

  it("flags a hand-edited backup that drops audit entries, and states the old and new lengths", async () => {
    const t = await populated();
    const file = JSON.parse(await (await createBackup(t.h.state()!, { name: t.name })).blob.text()) as BackupFile;
    const kept = file.db.audit.length;
    file.db.audit = file.db.audit.slice(0, 1); // a shorter history, as if the log had been cut
    const r = await importBackup(JSON.stringify(file), { name: t.name, actor: t.admin });
    expect(r.db.audit).toHaveLength(2);
    expect(r.db.audit.at(-1)).toMatchObject({ action: "backup.imported_history_changed", params: { auditBefore: kept, auditAfter: 1 } });
    expect(auditText(r.db.audit.at(-1)!.action, r.db.audit.at(-1)!.params)).toBe(`Imported a backup that replaced the audit history (${kept} entries before, 1 after)`);
  });

  it("a restore of the same history is not flagged", async () => {
    const t = await populated();
    const blob = (await createBackup(t.h.state()!, { name: t.name })).blob;
    const r = await importBackup(blob, { name: t.name, actor: t.admin });
    expect(r.db.audit.at(-1)).toMatchObject({ action: "backup.imported", actor: { accountId: t.admin.accountId } });
  });

  it("auditExtends: only a history that keeps every earlier entry unchanged counts as a continuation", () => {
    const e = (seq: number, at = "t") => ({ seq, at, actor: null, action: "x", target: { kind: "backup" as const, id: "b" }, params: {}, scope: {} });
    expect(auditExtends([], [])).toBe(true);
    expect(auditExtends([e(1)], [e(1), e(2)])).toBe(true);
    expect(auditExtends([e(1), e(2)], [e(1)])).toBe(false);
    expect(auditExtends([e(1, "a")], [e(1, "b"), e(2)])).toBe(false);
  });

  it("refuses to replace data saved by a newer version of the app", async () => {
    const s = await source();
    const t = await populated();
    const c = await openDB(t.name);
    const rec = await c.get("meta", "db");
    await c.put("meta", { ...rec, schemaVersion: 99 }, "db");
    c.close();
    await expect(importBackup(await blobOf(s), { name: t.name, actor: t.admin })).rejects.toMatchObject({ code: "newer_schema" });
    expect((await rawOf(t.name)).rec!.schemaVersion).toBe(99);
  });
});

describe("base64 in chunks", () => {
  it("matches the standard encoding across chunk boundaries", () => {
    for (const n of [0, 1, 2, 3, 4, 32_766, 32_767, 32_768, 3 * 1024 * 1024, 3 * 1024 * 1024 + 1, 7_000_001]) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 7) & 255);
      const joined = base64Pieces(bytes).join("");
      expect(joined === Buffer.from(bytes).toString("base64"), `length ${n}`).toBe(true);
      expect(Array.from(decodeBase64(joined)).length).toBe(n);
    }
  });

  it("refuses text that is not base64", () => {
    expect(() => decodeBase64("abc")).toThrow();
    expect(() => decodeBase64("ab!d")).toThrow();
  });
});
