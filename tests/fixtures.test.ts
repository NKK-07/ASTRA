// tests/fixtures/db-v1.json is the stored record of schema version 1 as T-092 steps 1 to 4 leave it (regenerate with
// WRITE_FIXTURE=1 npx vitest run tests/e2e.test.ts). The rule from docs/plan.md: the first schema bump writes its
// migration test against this real document, never against a hand-built one. Do not edit the file to make a test pass.
import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { openDB } from "idb";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests, loadDb } from "@/lib/client/idb";
import { parseBackup } from "@/lib/client/backup";
import type { Migration } from "@/lib/domain/migrations";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { uniqueDbName } from "./helpers";

afterEach(() => __resetLoaderForTests());

interface Fixture { schemaVersion: number; rev: number; data: Db }
const fixture = (): Fixture => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "db-v1.json"), "utf8")) as Fixture;

/** Puts the fixture into a fresh IndexedDB exactly as the app stored it. */
async function seed(name: string): Promise<Fixture> {
  await loadDb({ name }); // creates the object stores
  __resetLoaderForTests();
  const f = fixture();
  const c = await openDB(name);
  await c.put("meta", { schemaVersion: f.schemaVersion, rev: f.rev, savedAt: "2026-11-03T05:00:00.000Z", data: f.data }, "db");
  c.close();
  return f;
}

describe("tests/fixtures/db-v1.json", () => {
  it("is a real schema-version-1 document that passes the current validation and survives JSON strictly", () => {
    const f = fixture();
    expect(f.schemaVersion).toBe(1);
    expect(validateDb(f.data, DB_VALIDATOR_OPTS)).toEqual([]);
    expect(JSON.parse(JSON.stringify(f.data))).toStrictEqual(f.data);
    expect(f.data.accounts.map((a) => a.name)).toEqual(["Admin One", "Admin Two", "Oversight One"]);
    expect(f.data.audit.length).toBeGreaterThan(5);
  });

  it("loads unchanged with the current code", async () => {
    const name = uniqueDbName();
    const f = await seed(name);
    const { db, rev } = await loadDb({ name });
    expect(db).toEqual(f.data);
    expect(rev).toBe(f.rev);
  });

  it("migrates to the next schema version with a snapshot of the old document (template for the M2 migration test)", async () => {
    const name = uniqueDbName();
    const f = await seed(name);
    const step: Migration = (d) => ({ ...(d as Db) }); // replace with the real step when the schema changes
    const { db, rev } = await loadDb({ name, targetVersion: 2, migrations: { 2: step } });
    expect(rev).toBe(f.rev + 1);
    expect(db).toEqual(f.data);
    const c = await openDB(name);
    const snaps = (await c.getAll("snapshots")) as { reason: string; schemaVersion: number; data: Db }[];
    c.close();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ reason: "pre-migration", schemaVersion: 1 });
    expect(snaps[0].data).toEqual(f.data);
  });

  it("is accepted as the db of a backup file", async () => {
    const f = fixture();
    const text = JSON.stringify({ format: "astratest-backup", formatVersion: 1, exportedAt: "2026-11-03T05:00:00.000Z", schemaVersion: 1, rev: f.rev, db: f.data, blobs: [] });
    const parsed = await parseBackup(text);
    expect(parsed.db).toEqual(f.data);
  });
});
