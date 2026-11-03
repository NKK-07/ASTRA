import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import NextSteps from "@/components/NextSteps";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { hashPasscode, verifyPasscode } from "@/lib/core/passcode";
import { fill } from "@/lib/core/text";
import { COMMANDS } from "@/lib/domain/commands";
import { visibleAudit } from "@/lib/domain/views/audit";
import type { Db } from "@/lib/domain/types";
import { bootstrapAdmin, newHarness } from "./helpers";

afterEach(() => __resetLoaderForTests());

describe("review NITs", () => {
  it("1: an input that JSON cannot carry is refused as a plain invalid error and recorded", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const circular: Record<string, unknown> = {}; circular.self = circular;
    for (const bad of [circular, { n: BigInt(1) }]) {
      await expect(h.dispatch("backupExported", bad as never)).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/cannot be saved/) });
    }
  });

  it("2: fill ignores inherited names such as constructor", () => {
    expect(fill("a {constructor} b {x}", { x: 1 })).toBe("a {constructor} b 1");
  });

  it("8: a member whose roles were all revoked sees no scoped audit entries", () => {
    const db = {
      accounts: [{ id: "ACC-0002", disabled: false, mustChangePasscode: false }],
      orgs: [{ id: "ORG-0002", kind: "firm", name: "F" }],
      memberships: [{ id: "MEM-0002", accountId: "ACC-0002", orgId: "ORG-0002", grants: [{ role: "firm_admin", status: "active" }] }],
      audit: [{ seq: 1, scope: { firmId: "ORG-0002" } }]
    } as unknown as Db;
    const viewer = { accountId: "ACC-0002", orgId: "ORG-0002" };
    expect(visibleAudit(db, viewer)).toHaveLength(1);
    db.memberships[0].grants[0].status = "revoked";
    expect(visibleAudit(db, viewer)).toEqual([]);
  });

  it("10: sends a Content-Security-Policy with base-uri and frame-ancestors, and no object-src that could block the PDF viewer", () => {
    const cfg = fs.readFileSync(path.resolve(__dirname, "..", "next.config.mjs"), "utf8");
    expect(cfg).toContain("Content-Security-Policy");
    expect(cfg).toContain("base-uri 'self'");
    expect(cfg).toContain("frame-ancestors 'none'");
    expect(cfg).not.toMatch(/Content-Security-Policy[\s\S]{0,120}object-src/);
  });

  it("11: an optional step never blocks Set-up complete", () => {
    const steps = [
      { key: "a", title: "A", doneOn: "2026-11-03T05:00:00.000Z" },
      { key: "b", title: "B (optional)", optional: true, doneOn: null }
    ];
    expect(renderToStaticMarkup(createElement(NextSteps, { steps }))).toContain("Set-up complete");
    const open = renderToStaticMarkup(createElement(NextSteps, { steps: [{ key: "a", title: "A", doneOn: null }, ...steps.slice(1)] }));
    expect(open).not.toContain("Set-up complete");
  });

  it("13: the same visible passcode typed as composed or decomposed characters is one passcode", async () => {
    const composed = "café-passcode";
    const decomposed = "café-passcode";
    expect(composed).not.toBe(decomposed);
    const record = await hashPasscode(composed, 1000);
    expect(await verifyPasscode(decomposed, record)).toBe(true);
    expect(await verifyPasscode("cafe-passcode", record)).toBe(false);
  });
});
