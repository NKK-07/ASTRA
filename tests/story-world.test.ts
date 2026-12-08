// Story mode's starting world is built through the real commands; this runs it with the sealing service itself.
import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { canonicalString } from "@/lib/core/seal";
import { COMMANDS } from "@/lib/domain/commands";
import type { Db } from "@/lib/domain/types";
import { buildCanonical } from "@/lib/domain/views/records";
import { composeStoryWorld, STEPS } from "@/lib/client/story";
import { validateDb } from "@/lib/domain/validateDb";
import { passportPage } from "@/lib/domain/views/passport";
import { sealCanonical } from "@/lib/server/sealService";

describe("story world", () => {
  it("builds through the commands: REC-0001 waits for its sign-offs, REC-0002 is sealed and published", async () => {
    const { db, blobs } = await composeStoryWorld((c) => sealCanonical(c));
    expect(() => validateDb(db)).not.toThrow();
    const a = db.records.find((r) => r.id === "REC-0001")!;
    expect(a.result?.outcome).toBe("passed");
    expect(a.signoffs).toEqual([]);
    expect(a.seal).toBeFalsy();
    const b = db.records.find((r) => r.id === "REC-0002")!;
    expect(b.seal).toBeTruthy();
    expect(b.passport).toBeTruthy();
    expect(passportPage(db, "REC-0002")).toBeTruthy();
    for (const f of [...a.files, ...b.files]) expect(blobs.some((x) => x.sha256 === f.file.sha256)).toBe(true);
    for (const s of STEPS) if (s.who) expect(db.accounts.some((x) => x.email === s.who), s.who).toBe(true);
    expect(db.applications.find((x) => x.id === "APP-0001")?.status).toBeTruthy();
    expect(db.windows.some((w) => w.id === "WIN-0001")).toBe(true);
  }, 30000);

  it("lets each step's person do that step, in order, ending with a published passport", async () => {
    let { db } = await composeStoryWorld((c) => sealCanonical(c));
    const run = (who: string, name: string, input: unknown) => {
      const acc = db.accounts.find((a) => a.email === who)!;
      const m = db.memberships.find((x) => x.accountId === acc.id)!;
      const cmd = (COMMANDS as unknown as Record<string, (d: Db, c: unknown, i: unknown) => unknown>)[name];
      db = produce(db, (d) => { cmd(d, { now: new Date().toISOString(), actor: { accountId: acc.id, orgId: m.orgId } }, input); });
    };
    for (const [who, role] of [["ro1@example.test", "range_officer"], ["so1@example.test", "safety_officer"], ["qa1@example.test", "qa_liaison"], ["firma@example.test", "firm_representative"]]) {
      run(who, "signRecord", { recordId: "REC-0001", role });
    }
    const canonical = buildCanonical(db.records.find((r) => r.id === "REC-0001")!, db.meta.instanceId);
    run("ro1@example.test", "sealRecord", { recordId: "REC-0001", canonical: canonicalString(canonical), seal: await sealCanonical(canonical) });
    run("firma@example.test", "publishPassport", { recordId: "REC-0001" });
    const page = passportPage(db, "REC-0001")!;
    expect(page).toBeTruthy();
    expect(JSON.stringify(page)).toContain("QA liaison");
  }, 30000);
});
