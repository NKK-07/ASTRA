import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { readRawData } from "@/lib/client/rawData";
import { COMMANDS } from "@/lib/domain/commands";
import { bootstrapAdmin, newHarness, uniqueDbName } from "./helpers";

afterEach(() => __resetLoaderForTests());
const ROOT = path.resolve(__dirname, "..");

describe("error boundaries (S5)", () => {
  it("has app/error.tsx and app/global-error.tsx, both client components, both using the recovery screen", () => {
    for (const f of ["app/error.tsx", "app/global-error.tsx"]) {
      const text = fs.readFileSync(path.join(ROOT, f), "utf8");
      expect(text, f).toMatch(/^\s*"use client"/);
      expect(text, f).toMatch(/ErrorScreen/);
    }
    expect(fs.readFileSync(path.join(ROOT, "app/global-error.tsx"), "utf8")).toMatch(/<html[\s\S]*<body>/);
  });

  it("the recovery screen offers try again, reload and download raw data, shows a code and records a diagnostic", () => {
    const text = fs.readFileSync(path.join(ROOT, "components/ErrorScreen.tsx"), "utf8");
    for (const s of ["Try again", "Reload this page", "Download raw data", "Error code", "recordDiagnostic", "readRawData"]) expect(text).toContain(s);
  });
});

describe("readRawData: what the recovery screen downloads", () => {
  it("returns null, and creates nothing, when no database exists", async () => {
    const name = uniqueDbName();
    expect(await readRawData(name)).toBeNull();
    const dbs = await indexedDB.databases();
    expect(dbs.some((d) => d.name === name)).toBe(false);
  });

  it("returns the stored document and snapshots without going through the loader", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const raw = await readRawData(h.name);
    expect(raw).not.toBeNull();
    const stored = raw!.meta as { rev: number; data: { accounts: { email: string }[] } };
    expect(stored.rev).toBe(h.state()!.rev);
    expect(stored.data.accounts[0].email).toBe("admin1@example.com");
    expect(raw!.snapshots).toEqual([]);
    expect(raw!.note).toMatch(/Uploaded files are not included/);
    expect(JSON.stringify(raw)).not.toContain("undefined");
  });
});
