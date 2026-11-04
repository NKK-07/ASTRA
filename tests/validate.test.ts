import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBackup, parseBackup, type BackupFile } from "@/lib/client/backup";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { emptyDb } from "@/lib/domain/schema";
import type { ChecklistLayer, Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { signInAccountCount, signInGroups, defaultOrgFor } from "@/lib/domain/views/session";
import { validateCondition } from "@/lib/core/condition";
import { loadDb } from "@/lib/client/idb";
import type { Migration } from "@/lib/domain/migrations";
import { bootstrapAdmin, newHarness, quickHash, uniqueDbName } from "./helpers";

afterEach(() => __resetLoaderForTests());

/** A valid database with an admin, a second platform member and some audit history, as a plain mutable copy. */
async function valid(): Promise<Db> {
  const h = newHarness(COMMANDS);
  await bootstrapAdmin(h);
  await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.com", role: "mod_oversight", passcode: await quickHash("initial-one") });
  return JSON.parse(JSON.stringify(h.state()!.db)) as Db;
}
const messages = (db: unknown) => validateDb(db as Db).join("\n");

describe("validateDb: the review's three crash inputs (S4), through parseBackup", () => {
  async function backupText(mutate: (db: Db) => void): Promise<string> {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const file = JSON.parse(await (await createBackup(h.state()!, { name: h.name })).blob.text()) as BackupFile;
    mutate(file.db);
    return JSON.stringify(file);
  }

  it("accounts: [null] is refused with a message, not a TypeError", async () => {
    const text = await backupText((db) => { (db.accounts as unknown[]) = [null]; });
    await expect(parseBackup(text)).rejects.toMatchObject({ name: "DomainError", message: expect.stringMatching(/accounts\[0\] is not an object/) });
  });

  it("a membership with no grants is refused", async () => {
    const text = await backupText((db) => { delete (db.memberships[0] as unknown as Record<string, unknown>).grants; });
    await expect(parseBackup(text)).rejects.toMatchObject({ name: "DomainError", message: expect.stringMatching(/Membership MEM-0001: "grants" is missing/) });
  });

  it("a counter that is a string is refused", async () => {
    const text = await backupText((db) => { (db.counters as Record<string, unknown>).ACC = "abc"; });
    await expect(parseBackup(text)).rejects.toMatchObject({ name: "DomainError", message: expect.stringMatching(/Counter ACC is "abc"/) });
  });
});

describe("validateDb: depth", () => {
  it("accepts a real database", async () => expect(await valid().then((d) => validateDb(d))).toEqual([]));

  it("never throws, whatever it is given", () => {
    const hostile: unknown[] = [null, undefined, 0, "x", [], [null], {}, { counters: null }, { accounts: "no" }, JSON.parse("{\"__proto__\":{\"a\":1}}")];
    for (const v of hostile) expect(() => validateDb(v as Db), JSON.stringify(v)).not.toThrow();
    for (const v of hostile) expect(validateDb(v as Db).length, JSON.stringify(v)).toBeGreaterThan(0);
  });

  it("refuses null and non-object entries in every collection", async () => {
    for (const bad of [null, 7, "x", [1]]) {
      const db = await valid();
      (db.firmDocuments as unknown[]).push(bad);
      expect(messages(db), JSON.stringify(bad)).toMatch(/firmDocuments\[0\] is not an object/);
    }
  });

  it("refuses duplicate and missing IDs", async () => {
    const db = await valid();
    db.accounts.push({ ...db.accounts[0] });
    expect(messages(db)).toMatch(/ID ACC-0001 appears more than once/);
    const db2 = await valid();
    delete (db2.orgs[0] as unknown as Record<string, unknown>).id;
    expect(messages(db2)).toMatch(/orgs\[0\] has no ID/);
  });

  it("refuses counters that are negative, fractional, huge or not numbers", async () => {
    for (const bad of [-1, 1.5, Number.MAX_SAFE_INTEGER + 2, NaN, null, "1", true, {}]) {
      const db = await valid();
      (db.counters as Record<string, unknown>).MEM = bad;
      expect(messages(db), String(bad)).toMatch(/Counter MEM is/);
    }
  });

  it("refuses an audit log whose numbers do not strictly increase", async () => {
    const db = await valid();
    db.audit[1].seq = db.audit[0].seq;
    expect(messages(db)).toMatch(/Audit entry 2/);
    const db2 = await valid();
    (db2.audit[0] as unknown as Record<string, unknown>).seq = "1";
    expect(messages(db2)).toMatch(/Audit entry 1/);
  });

  it("refuses a membership pointing at an account or organisation that does not exist", async () => {
    const db = await valid();
    db.memberships[0].accountId = "ACC-0099";
    expect(messages(db)).toMatch(/Membership MEM-0001: its account does not exist/);
  });

  it("refuses incomplete accounts, organisations and grants", async () => {
    const db = await valid();
    (db.accounts[0] as unknown as Record<string, unknown>).disabled = "no";
    (db.orgs[0] as unknown as Record<string, unknown>).kind = "ministry";
    (db.memberships[0].grants[0] as unknown as Record<string, unknown>).status = "maybe";
    const m = messages(db);
    expect(m).toMatch(/"disabled" is not true or false/);
    expect(m).toMatch(/unknown kind "ministry"/);
    expect(m).toMatch(/grant 1 is not valid/);
  });

  it("refuses malformed checklist layers instead of throwing", async () => {
    const db = await valid();
    db.checklistLayers.push({ id: "bad-layer", kind: "owner", draft: null, versions: [], nextLineNo: 1, nextQuestionNo: 1 } as unknown as ChecklistLayer);
    expect(messages(db)).toMatch(/Checklist bad-layer: its lines or questions are not valid/);
  });
});

describe("signInGroups and friends tolerate bad data without crashing (S4)", () => {
  it("skips a null account, a membership with no grants and a missing list", async () => {
    const db = await valid();
    const bad = JSON.parse(JSON.stringify(db)) as Db;
    (bad.accounts as unknown[]).unshift(null);
    delete (bad.memberships[0] as unknown as Record<string, unknown>).grants;
    (bad.memberships as unknown[]).push(null);
    expect(() => signInGroups(bad, "")).not.toThrow();
    expect(() => signInGroups(bad, "one")).not.toThrow();
    expect(() => signInAccountCount(bad)).not.toThrow();
    expect(() => defaultOrgFor(bad, "ACC-0001")).not.toThrow();
    const noLists = { ...bad, orgs: undefined, memberships: undefined, accounts: undefined } as unknown as Db;
    expect(signInGroups(noLists)).toEqual([]);
    expect(signInAccountCount(noLists)).toBe(0);
    expect(signInGroups(bad)[0].accounts[0].roleLabels).toEqual([]); // the membership without grants lists no roles
  });
});

describe("validateCondition wiring (S11)", () => {
  const line = (condition: unknown) => ({ key: "P-1", name: "Line", reason: "r", type: "text", requirement: "required", stage: "apply", condition, visibleToRoles: [] });
  const lineDb = (condition: unknown = { op: "always" }): Db => {
    const db = emptyDb("2026-11-03T05:00:00.000Z");
    db.checklistLayers.push({
      id: "platform", kind: "platform", nextLineNo: 2, nextQuestionNo: 1, versions: [],
      draft: { questions: [], overrides: [], lines: [line(condition)] }
    } as unknown as ChecklistLayer);
    return db;
  };

  it("DB_VALIDATOR_OPTS carries the real validateCondition from lib/core/condition.ts", () => {
    expect(DB_VALIDATOR_OPTS.validateCondition).toBe(validateCondition);
  });

  it("a valid condition passes, and a bad one is refused, with the options and also without any (the default is the real validator)", () => {
    expect(validateDb(lineDb(), DB_VALIDATOR_OPTS)).toEqual([]);
    expect(validateDb(lineDb())).toEqual([]);
    for (const opts of [DB_VALIDATOR_OPTS, undefined]) {
      expect(validateDb(lineDb({ op: "bogus" }), opts).join(" | ")).toMatch(/Checklist platform line P-1: Unknown condition "bogus"/);
      expect(validateDb(lineDb({ op: "answer", question: "platform:Q-9", equals: true }), opts).join(" | ")).toMatch(/question that does not exist/);
    }
  });

  it("a stored version's conditions are checked too, not only the draft", () => {
    const db = lineDb();
    (db.checklistLayers[0] as unknown as { versions: unknown[] }).versions = [{ version: 1, publishedAt: "2026-11-03T05:00:00.000Z", publishedBy: {}, questions: [], overrides: [], lines: [line({ op: "in", fact: "scheme", values: [] })] }];
    expect(validateDb(db, DB_VALIDATOR_OPTS).join(" | ")).toMatch(/needs 1 to 20 values/);
  });

  it("a custom validator can still be injected (used by migration tests) and is called per line", () => {
    const seen: unknown[] = [];
    expect(validateDb(lineDb(), { validateCondition: (c) => { seen.push(c); return []; } })).toEqual([]);
    expect(seen).toEqual([{ op: "always" }]);
    expect(validateDb(lineDb(), { validateCondition: () => ["bad op"] }).join(" | ")).toMatch(/Checklist platform line P-1: bad op/);
  });

  it("call site 1, the loader: a migration that leaves a bad condition behind is migration_failed and changes nothing", async () => {
    const name = uniqueDbName();
    await loadDb({ name });
    __resetLoaderForTests();
    const addsBadLine: Migration = (d) => ({ ...(d as object), checklistLayers: lineDb({ op: "bogus" }).checklistLayers });
    await expect(loadDb({ name, targetVersion: 2, migrations: { 2: addsBadLine } })).rejects.toMatchObject({ code: "migration_failed" });
    __resetLoaderForTests();
    const ok: Migration = (d) => ({ ...(d as object), checklistLayers: lineDb().checklistLayers });
    await expect(loadDb({ name, targetVersion: 2, migrations: { 2: ok } })).resolves.toBeTruthy();
  });

  it("call site 2, backup import: a backup holding a bad condition is refused with the validator's message", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const file = JSON.parse(await (await createBackup(h.state()!, { name: h.name })).blob.text()) as BackupFile;
    file.db.checklistLayers[0].draft.lines.push(line({ op: "all", args: [] }) as never);
    file.db.checklistLayers[0].nextLineNo = 2;
    await expect(parseBackup(JSON.stringify(file))).rejects.toMatchObject({ name: "DomainError", message: expect.stringMatching(/Checklist platform line P-1: “All of” needs 1 to 10 parts/) });
  });

  it("every non-test validateDb call passes DB_VALIDATOR_OPTS, so the validator is wired once", () => {
    const root = path.resolve(__dirname, "..");
    const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []));
    const bare: string[] = [];
    const using: string[] = [];
    for (const dir of ["app", "components", "lib"]) {
      for (const f of walk(path.join(root, dir))) {
        if (f.endsWith(path.join("domain", "validateDb.ts"))) continue;
        const text = fs.readFileSync(f, "utf8");
        for (const m of text.matchAll(/\bvalidateDb\(([^)]*)\)/g)) {
          using.push(path.relative(root, f));
          if (!/DB_VALIDATOR_OPTS/.test(m[1])) bare.push(`${path.relative(root, f)}: validateDb(${m[1]})`);
        }
      }
    }
    expect(bare).toEqual([]);
    expect(using.map((p) => p.split(path.sep).join("/")).sort()).toEqual(["lib/client/backup.ts", "lib/client/idb.ts", "lib/server/pgStorage.ts"]);
  });
});
