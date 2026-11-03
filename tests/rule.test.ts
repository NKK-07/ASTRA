// M4-01: the priority rule. Real dispatcher on fake-indexeddb; everything built through commands.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { DEFAULT_WEIGHTS } from "@/lib/core/scheduler";
import { COMMANDS } from "@/lib/domain/commands";
import { RULE_UNCHANGED_MESSAGE } from "@/lib/domain/commands/rule";
import { PENDING_RA_MESSAGE } from "@/lib/domain/permissions";
import { auditText } from "@/lib/domain/audit";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { DEFAULTS_TAG, isDefaultRule, ruleLines, rulePage } from "@/lib/domain/views/rule";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility } from "./helpers";

afterEach(() => __resetLoaderForTests());

const NEW = { weights: { ...DEFAULT_WEIGHTS, funded: 35 }, perFirmCap: null, batching: true };

async function world(kind: "proof_range" | "lab" = "proof_range") {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const f = await setupFacility(h, admin, { kind });
  const db = () => h.state()!.db;
  let ra: { accountId: string } | null = null;
  if (kind === "proof_range") {
    const r = await addStaff(h, "Authority One", "ra@example.test", ["range_authority"]);
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: r.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(h, r.accountId, f.facilityId);
    ra = r;
  }
  const asRa = () => h.as(ra!.accountId, f.facilityId);
  return { h, admin, db, f, ra, asRa };
}

describe("saveRuleVersion", () => {
  it("appends version 2 and leaves version 1 as it was", async () => {
    const { h, db, f, asRa, ra } = await world();
    const v1 = db().priorityRules.find((r) => r.facilityId === f.facilityId)!;
    expect(v1).toMatchObject({ version: 1, createdBy: null, note: "AstraTest defaults, not SOP" });
    asRa();
    await expect(h.dispatch("saveRuleVersion", { ...NEW, note: "Funded projects first" })).resolves.toEqual({ version: 2 });
    const rules = db().priorityRules.filter((r) => r.facilityId === f.facilityId);
    expect(rules.map((r) => r.version)).toEqual([1, 2]);
    expect(rules[0]).toBe(v1);
    expect(rules[1]).toMatchObject({ weights: { ...DEFAULT_WEIGHTS, funded: 35 }, perFirmCap: null, batching: true, note: "Funded projects first", createdBy: { accountId: ra!.accountId, name: "Authority One" } });
    const last = db().audit[db().audit.length - 1];
    expect(last).toMatchObject({ action: "rule.versioned", params: { version: 2 }, scope: { facilityId: f.facilityId }, actor: { accountId: ra!.accountId } });
    expect(auditText(last.action, last.params)).toBe("Saved priority rule version 2");
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);

    await expect(h.dispatch("saveRuleVersion", { ...NEW, perFirmCap: 1 })).resolves.toEqual({ version: 3 });
    expect(db().priorityRules.filter((r) => r.facilityId === f.facilityId).at(-1)).toMatchObject({ version: 3, perFirmCap: 1 });
  });

  it("checks every number with the scheduler's validateRule and writes nothing when it refuses", async () => {
    const { h, db, asRa } = await world();
    asRa();
    const before = db();
    const w = DEFAULT_WEIGHTS;
    const bad = [
      { ...NEW, weights: { ...w, funded: 101 } }, { ...NEW, weights: { ...w, milestone: -1 } }, { ...NEW, weights: { ...w, firstTime: 2.5 } },
      { ...NEW, weights: { ...w, waitingDaysPerPoint: 0 } }, { ...NEW, weights: { ...w, waitingDaysPerPoint: 31 } },
      { ...NEW, perFirmCap: 0 }, { ...NEW, perFirmCap: 51 }, { ...NEW, batching: "yes" as never },
      { ...NEW, weights: undefined as never }, undefined as never
    ];
    for (const input of bad) await expect(h.dispatch("saveRuleVersion", input), JSON.stringify(input)).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("saveRuleVersion", { ...NEW, weights: { ...w, funded: 101 } })).rejects.toMatchObject({ message: "Funded scheme must be a whole number from 0 to 100" });
    expect(db()).toBe(before);
  });

  it("refuses to save the values already in force", async () => {
    const { h, asRa } = await world();
    asRa();
    await expect(h.dispatch("saveRuleVersion", { weights: { ...DEFAULT_WEIGHTS }, perFirmCap: null, batching: true })).rejects.toMatchObject({ code: "conflict", message: RULE_UNCHANGED_MESSAGE });
  });

  it("is for the confirmed range authority only", async () => {
    const { h, admin, f, db } = await world();
    h.as(f.ownerId, f.facilityId);
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await chooseOwnPasscode(h, op.accountId, f.facilityId);
    h.as(f.ownerId, f.facilityId);
    const pending = await addStaff(h, "Authority Two", "ra2@example.test", ["range_authority"]);
    await chooseOwnPasscode(h, pending.accountId, f.facilityId);
    const before = db();
    for (const who of [[f.ownerId, f.facilityId], [op.accountId, f.facilityId], [admin.accountId, admin.orgId]] as const) {
      h.as(who[0], who[1]);
      await expect(h.dispatch("saveRuleVersion", NEW)).rejects.toMatchObject({ code: "forbidden" });
    }
    h.as(pending.accountId, f.facilityId);
    await expect(h.dispatch("saveRuleVersion", NEW)).rejects.toMatchObject({ code: "forbidden", message: PENDING_RA_MESSAGE });
    expect(db()).toBe(before);
  });

  it("another facility's range authority changes only its own rule", async () => {
    const { h, admin, db, f } = await world();
    const other = await setupFacility(h, admin, { name: "Proof Range B", email: "owner2@example.test" });
    const r = await addStaff(h, "Authority B", "rab@example.test", ["range_authority"]);
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: r.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(h, r.accountId, other.facilityId);
    await h.dispatch("saveRuleVersion", NEW);
    expect(db().priorityRules.filter((x) => x.facilityId === f.facilityId).map((x) => x.version)).toEqual([1]);
    expect(db().priorityRules.filter((x) => x.facilityId === other.facilityId).map((x) => x.version)).toEqual([1, 2]);
  });
});

describe("rule views", () => {
  it("words each factor with its points and tags the defaults", async () => {
    const lines = ruleLines(DEFAULT_WEIGHTS).map((l) => l.sentence);
    expect(lines).toEqual([
      "Milestone accepted by the range: +40 points",
      "Waiting since approval: +1 point per 3 days, up to 30",
      "Funded scheme: +20 points",
      "First time at this facility: +10 points"
    ]);
    expect(DEFAULTS_TAG).toBe("AstraTest defaults, not SOP");

    const { h, db, f, asRa } = await world();
    asRa();
    const actor = { accountId: db().memberships.find((m) => m.orgId === f.facilityId && m.grants.some((g) => g.role === "range_authority"))!.accountId, orgId: f.facilityId };
    let page = rulePage(db(), actor)!;
    expect(page).toMatchObject({ canEdit: true, pendingRangeAuthority: false });
    expect(page.current).toMatchObject({ version: 1, inForce: true, isDefault: true, by: null });
    await h.dispatch("saveRuleVersion", NEW);
    page = rulePage(db(), actor)!;
    expect(page.history.map((x) => [x.version, x.isDefault, x.inForce])).toEqual([[2, false, true], [1, true, false]]);
    expect(page.current.by).toBe("Authority One");
    expect(isDefaultRule({ weights: DEFAULT_WEIGHTS, perFirmCap: 2, batching: true })).toBe(false);
  });

  it("is read-only for the owner and empty for a firm", async () => {
    const { db, f } = await world();
    expect(rulePage(db(), { accountId: f.ownerId, orgId: f.facilityId })).toMatchObject({ canEdit: false });
    expect(rulePage(db(), null)).toBeNull();
  });
});
