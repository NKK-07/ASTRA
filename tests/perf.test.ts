import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests, idbStorage } from "@/lib/client/idb";
import { appendAudit } from "@/lib/domain/audit";
import type { Command } from "@/lib/domain/commands/types";
import { emptyDb } from "@/lib/domain/schema";
import type { AuditEntry, AccessEvent } from "@/lib/domain/types";
import { FIXED_NOW, newHarness, openAnotherTab, uniqueDbName } from "./helpers";

afterEach(() => __resetLoaderForTests());

const stamp = { accountId: "ACC-0001", name: "Asha", orgId: "ORG-0001", orgName: "Platform", orgKind: "platform" as const, roles: ["platform_admin" as const] };

const audited: Command<void> = (d, ctx) => { appendAudit(d, ctx, "auth.signed_in", { kind: "account", id: "ACC-0001" }, {}, {}); };

describe("performance budget (plan risk 9.1-4)", () => {
  it("one dispatch on 20,000 audit entries and 2,000 access events finishes under 250 ms (best of 5)", async () => {
    const name = uniqueDbName();
    // build the large stored document directly, then read it back through a fresh "tab"
    const seed = idbStorage(name);
    const { db, rev } = await seed.load();
    const big = { ...emptyDb(FIXED_NOW), meta: db.meta };
    big.accounts = [{ id: "ACC-0001", name: "Asha", email: "a@example.com", createdAt: FIXED_NOW, createdBy: null, mustChangePasscode: false, disabled: false, passcode: { algo: "PBKDF2-SHA256", iterations: 1000, saltB64: "AA==", hashB64: "AA==" } }];
    big.orgs = [{ id: "ORG-0001", kind: "platform", name: "Platform", createdAt: FIXED_NOW, createdBy: "ACC-0001", verification: { status: "verified", history: [] } }];
    big.memberships = [{ id: "MEM-0001", accountId: "ACC-0001", orgId: "ORG-0001", createdAt: FIXED_NOW, grants: [] }];
    big.counters = { ACC: 1, ORG: 1, MEM: 1, AUD: 20_000, ACX: 2_000 };
    big.audit = Array.from({ length: 20_000 }, (_, i): AuditEntry => ({
      seq: i + 1, at: FIXED_NOW, actor: stamp, action: "auth.signed_in", target: { kind: "account", id: "ACC-0001" }, params: { n: i }, scope: {}
    }));
    big.accessLog = Array.from({ length: 2_000 }, (_, i): AccessEvent => ({
      id: `ACX-${String(i + 1).padStart(4, "0")}`, at: FIXED_NOW, viewer: stamp, viewerKind: "platform_admin", firmId: "ORG-0002",
      file: { sha256: "a".repeat(64), name: "f.pdf" }, context: { kind: "application_line", id: "APP-0001", label: "line" }, action: "open"
    }));
    await seed.commit(rev, big);

    openAnotherTab();
    const h = newHarness({ audited }, { name });
    h.as("ACC-0001", "ORG-0001");
    await h.storage.load(); // loading the stored document is not part of the budget

    // The whole suite runs files in parallel, so one sample can be slowed by other workers. Take the best of five
    // dispatches on the same large document: a real regression slows every sample, a noisy neighbour slows only some.
    const RUNS = 5;
    const samples: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const t0 = performance.now();
      await h.dispatch("audited", undefined);
      samples.push(performance.now() - t0);
    }
    const best = Math.min(...samples);
    // eslint-disable-next-line no-console
    console.log(`perf: best of ${RUNS} dispatches on 20,000 audit entries and 2,000 access events took ${best.toFixed(1)} ms (all: ${samples.map((x) => x.toFixed(0)).join(", ")} ms)`);
    expect((await h.raw()).data.audit).toHaveLength(20_000 + RUNS);
    expect(best).toBeLessThan(250);
  });
});
