// M4-02: reserved windows (create, open, close, who sees them). Real dispatcher on fake-indexeddb.
// Later tasks add slot requests and allocation to this file.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import { CLOSES_BEFORE_MESSAGE, NOT_VERIFIED_MESSAGE, PROOF_RANGE_ONLY_MESSAGE, quarterMessage, windowDays } from "@/lib/domain/commands/windows";
import type { Command } from "@/lib/domain/commands/types";
import { actorStamp } from "@/lib/domain/stamp";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { windowPage, windowsList } from "@/lib/domain/views/windows";
import { appWorld, fillAndSubmit, newDraft } from "./appWorld";
import { addStaff, bootstrapAdmin, chooseOwnPasscode, newHarness, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

// Test-only commands that stand in for things other tasks create.
const forceRangeAuthority: Command<{ facilityId: string; accountId: string }> = (d, ctx, i) => {
  const m = d.memberships.find((x) => x.orgId === i.facilityId && x.accountId === i.accountId)!;
  m.grants.push({ role: "range_authority", status: "active", grantedBy: actorStamp(d, ctx.actor!), grantedAt: ctx.now });
};
const unverify: Command<{ orgId: string }> = (d, _c, i) => { d.orgs.find((o) => o.id === i.orgId)!.verification.status = "pending"; };
const PLUS = { ...COMMANDS, forceRangeAuthority, unverify };

const NEXT_Q = { startDate: "2027-01-12", dayCount: 3, dayHours: 8, closesOn: "2027-01-05" };

async function world(kind: "proof_range" | "lab" = "proof_range") {
  const h = newHarness(PLUS);
  const admin = await bootstrapAdmin(h);
  const f = await setupFacility(h, admin, { kind });
  const db = () => h.state()!.db;
  const r = await addStaff(h, "Authority One", "ra@example.test", ["range_authority"]).catch(() => null);
  if (r) {
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: r.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(h, r.accountId, f.facilityId);
  } else {
    // a lab cannot appoint one; put the grant in by hand to prove the command refuses on the facility kind itself
    const op = await addStaff(h, "Authority One", "ra@example.test", ["operator"]);
    await h.dispatch("forceRangeAuthority", { facilityId: f.facilityId, accountId: op.accountId });
    await chooseOwnPasscode(h, op.accountId, f.facilityId);
    return { h, admin, db, f, raId: op.accountId };
  }
  return { h, admin, db, f, raId: r.accountId };
}

describe("createWindow", () => {
  it("creates a draft of three consecutive days in the quarter of the first day, and audits it with counts only", async () => {
    const { h, db, f } = await world();
    await expect(h.dispatch("createWindow", { startDate: NEXT_Q.startDate, dayHours: 8, closesOn: NEXT_Q.closesOn })).resolves.toEqual({ windowId: "WIN-0001" });
    expect(db().windows[0]).toMatchObject({
      id: "WIN-0001", facilityId: f.facilityId, quarter: "Q4 FY2026-27", days: ["2027-01-12", "2027-01-13", "2027-01-14"],
      dayHours: 8, closesOn: "2027-01-05", status: "draft", proposals: [], bumps: [], createdBy: { name: "Authority One" }
    });
    const e = db().audit.at(-1)!;
    expect(e).toMatchObject({ action: "window.created", target: { kind: "window", id: "WIN-0001" }, scope: { facilityId: f.facilityId, windowId: "WIN-0001" }, params: { window: "WIN-0001", days: 3 } });
    expect(Object.keys(e.scope)).not.toContain("firmId");
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
    expect(windowDays("2027-01-30", 3)).toEqual(["2027-01-30", "2027-01-31", "2027-02-01"]);
  });

  it("takes a different number of days", async () => {
    const { h, db } = await world();
    await h.dispatch("createWindow", { ...NEXT_Q, dayCount: 5 });
    expect(db().windows[0].days).toHaveLength(5);
  });

  it("refuses days that cross a financial-year quarter, naming the quarter", async () => {
    const { h, db } = await world();
    const before = db();
    await expect(h.dispatch("createWindow", { ...NEXT_Q, startDate: "2027-03-30", closesOn: "2027-03-20" }))
      .rejects.toMatchObject({ code: "invalid", message: "All days must fall in one financial-year quarter (Q4: Jan–Mar)." });
    await expect(h.dispatch("createWindow", { ...NEXT_Q, startDate: "2027-06-29", closesOn: "2027-06-20" }))
      .rejects.toMatchObject({ message: "All days must fall in one financial-year quarter (Q1: Apr–Jun)." });
    expect(quarterMessage("2026-12-30")).toBe("All days must fall in one financial-year quarter (Q3: Oct–Dec).");
    expect(db()).toBe(before);
    // 30 Mar to 31 Mar alone is fine
    await expect(h.dispatch("createWindow", { ...NEXT_Q, startDate: "2027-03-30", dayCount: 2, closesOn: "2027-03-20" })).resolves.toBeTruthy();
  });

  it("refuses a closing date on or after the first day, and bad hours, days or dates", async () => {
    const { h, db } = await world();
    const before = db();
    await expect(h.dispatch("createWindow", { ...NEXT_Q, closesOn: "2027-01-12" })).rejects.toMatchObject({ message: CLOSES_BEFORE_MESSAGE });
    await expect(h.dispatch("createWindow", { ...NEXT_Q, closesOn: "2027-01-20" })).rejects.toMatchObject({ message: CLOSES_BEFORE_MESSAGE });
    for (const dayHours of [0, 0.5, 25, Number.NaN, "8" as never]) await expect(h.dispatch("createWindow", { ...NEXT_Q, dayHours }), String(dayHours)).rejects.toMatchObject({ code: "invalid" });
    for (const dayCount of [0, 11, 2.5]) await expect(h.dispatch("createWindow", { ...NEXT_Q, dayCount }), String(dayCount)).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("createWindow", { ...NEXT_Q, startDate: "2027-13-01" })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("createWindow", { ...NEXT_Q, closesOn: "tomorrow" })).rejects.toMatchObject({ code: "invalid" });
    await expect(h.dispatch("createWindow", undefined as never)).rejects.toMatchObject({ code: "invalid" });
    expect(db()).toBe(before);
    await expect(h.dispatch("createWindow", { ...NEXT_Q, dayHours: 24 })).resolves.toBeTruthy();
    await expect(h.dispatch("createWindow", { ...NEXT_Q, dayHours: 1 })).resolves.toBeTruthy();
  });

  it("a lab cannot create a window: its owner has no capability, and even a range authority grant is refused by the facility kind", async () => {
    const lab = await world("lab");
    lab.h.as(lab.f.ownerId, lab.f.facilityId);
    await expect(lab.h.dispatch("createWindow", NEXT_Q)).rejects.toMatchObject({ code: "forbidden" });
    lab.h.as(lab.raId, lab.f.facilityId);
    await expect(lab.h.dispatch("createWindow", NEXT_Q)).rejects.toMatchObject({ code: "not_allowed_in_state", message: PROOF_RANGE_ONLY_MESSAGE });
    expect(PROOF_RANGE_ONLY_MESSAGE).toBe("Reserved windows are for proof ranges only (SOP)");
    expect(lab.db().windows).toEqual([]);
  });

  it("needs a verified facility", async () => {
    const { h, db, f } = await world();
    await h.dispatch("unverify", { orgId: f.facilityId });
    await expect(h.dispatch("createWindow", NEXT_Q)).rejects.toMatchObject({ code: "not_allowed_in_state", message: NOT_VERIFIED_MESSAGE });
    expect(db().windows).toEqual([]);
  });

  it("is for the range authority only, and a pending appointment says why", async () => {
    const { h, admin, db, f } = await world();
    h.as(f.ownerId, f.facilityId);
    const op = await addStaff(h, "Operator One", "op1@example.test", ["operator"]);
    await chooseOwnPasscode(h, op.accountId, f.facilityId);
    h.as(f.ownerId, f.facilityId);
    const pend = await addStaff(h, "Authority Two", "ra2@example.test", ["range_authority"]);
    await chooseOwnPasscode(h, pend.accountId, f.facilityId);
    for (const who of [[f.ownerId, f.facilityId], [op.accountId, f.facilityId], [admin.accountId, admin.orgId]] as const) {
      h.as(who[0], who[1]);
      await expect(h.dispatch("createWindow", NEXT_Q)).rejects.toMatchObject({ code: "forbidden" });
    }
    h.as(pend.accountId, f.facilityId);
    await expect(h.dispatch("createWindow", NEXT_Q)).rejects.toMatchObject({ code: "forbidden", message: "Your range authority appointment is waiting for admin confirmation." });
    expect(db().windows).toEqual([]);
  });
});

describe("openWindow and closeWindow", () => {
  it("move draft → open → closed and audit each step", async () => {
    const { h, db, f } = await world();
    const { windowId } = await h.dispatch("createWindow", NEXT_Q);
    await h.dispatch("openWindow", { windowId });
    expect(db().windows[0].status).toBe("open");
    await h.dispatch("closeWindow", { windowId });
    expect(db().windows[0].status).toBe("closed");
    expect(db().audit.slice(-3).map((e) => e.action)).toEqual(["window.created", "window.opened", "window.closed"]);
    expect(db().audit.at(-1)).toMatchObject({ scope: { facilityId: f.facilityId, windowId }, params: { window: windowId } });
    expect(validateDb(db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("refuses steps out of order and never goes back", async () => {
    const { h, db } = await world();
    const { windowId } = await h.dispatch("createWindow", NEXT_Q);
    await expect(h.dispatch("closeWindow", { windowId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await h.dispatch("openWindow", { windowId });
    await expect(h.dispatch("openWindow", { windowId })).rejects.toMatchObject({ code: "not_allowed_in_state", message: "This window is already open." });
    await h.dispatch("closeWindow", { windowId });
    await expect(h.dispatch("openWindow", { windowId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(h.dispatch("closeWindow", { windowId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    expect(db().windows[0].status).toBe("closed");
    await expect(h.dispatch("openWindow", { windowId: "WIN-0099" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("another facility's range authority cannot touch the window", async () => {
    const { h, admin, db } = await world();
    const { windowId } = await h.dispatch("createWindow", NEXT_Q);
    const other = await setupFacility(h, admin, { name: "Proof Range B", email: "owner2@example.test" });
    const r = await addStaff(h, "Authority B", "rab@example.test", ["range_authority"]);
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: r.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(h, r.accountId, other.facilityId);
    await expect(h.dispatch("openWindow", { windowId })).rejects.toMatchObject({ code: "forbidden" });
    await expect(h.dispatch("closeWindow", { windowId })).rejects.toMatchObject({ code: "forbidden" });
    expect(db().windows[0].status).toBe("draft");
  });
});

describe("who sees which windows", () => {
  it("the facility sees its own windows (drafts too); a firm sees none without an approved application; oversight sees all", async () => {
    const { h, admin, db, f, raId } = await world();
    const { windowId } = await h.dispatch("createWindow", NEXT_Q);
    const firm = await setupFirm(h, admin);

    const ra = { accountId: raId, orgId: f.facilityId };
    const owner = { accountId: f.ownerId, orgId: f.facilityId };
    expect(windowsList(db(), ra)).toMatchObject({ viewer: "staff", canManage: true, notProofRange: false, rows: [{ id: windowId, status: "draft", facilityName: "Proof Range A" }] });
    expect(windowsList(db(), owner)).toMatchObject({ canManage: false });
    expect(windowsList(db(), owner).rows).toHaveLength(1);
    expect(windowPage(db(), ra, windowId, "2026-11-03")).toMatchObject({ viewer: "staff", canManage: true, nextAction: "open", ruleVersion: 1, closesInDays: 63, quarterLabel: "Q4 FY2026-27 (Jan–Mar 2027)" });
    expect(windowPage(db(), owner, windowId, "2026-11-03")).toMatchObject({ canManage: false, nextAction: null });

    const firmActor = { accountId: firm.accountId, orgId: firm.firmId };
    h.as(raId, f.facilityId);
    await h.dispatch("openWindow", { windowId });
    expect(windowsList(db(), firmActor)).toMatchObject({ viewer: "firm", rows: [] });
    expect(windowPage(db(), firmActor, windowId, "2026-11-03")).toBeNull();

    const pa = { accountId: admin.accountId, orgId: admin.orgId };
    expect(windowsList(db(), pa)).toMatchObject({ viewer: "oversight" });
    expect(windowsList(db(), pa).rows).toHaveLength(1);
    expect(windowPage(db(), pa, windowId, "2026-11-03")).toMatchObject({ viewer: "oversight", nextAction: null });
  });

  it("a lab's people are told reserved windows apply to proof ranges only", async () => {
    const { db, f } = await world("lab");
    expect(windowsList(db(), { accountId: f.ownerId, orgId: f.facilityId })).toMatchObject({ viewer: "staff", notProofRange: true, canManage: false, rows: [] });
  });

  it("another facility's staff do not see the window", async () => {
    const { h, admin, db } = await world();
    const { windowId } = await h.dispatch("createWindow", NEXT_Q);
    const other = await setupFacility(h, admin, { name: "Proof Range B", email: "owner2@example.test" });
    const actor = { accountId: other.ownerId, orgId: other.facilityId };
    expect(windowsList(db(), actor).rows).toEqual([]);
    expect(windowPage(db(), actor, windowId, "2026-11-03")).toBeNull();
  });

  it("a firm sees only windows of facilities where it has an approved application, and never a draft window", async () => {
    const w = await appWorld();
    w.as(w.owner);
    const authority = await addStaff(w.h, "Authority One", "authority1@example.test", ["range_authority"]);
    w.as(w.admin);
    await w.h.dispatch("confirmRoleGrant", { membershipId: authority.membershipId, role: "range_authority", decision: "confirm" });
    await chooseOwnPasscode(w.h, authority.accountId, w.facilityId);
    const { windowId } = await w.h.dispatch("createWindow", NEXT_Q);

    const beta = await setupFirm(w.h, w.admin, { name: "Beta Systems", email: "firmb@example.test" });
    const betaWho = { accountId: beta.accountId, orgId: beta.firmId };
    const rows = (who: { accountId: string; orgId: string }) => windowsList(w.db(), who).rows.map((r) => r.id);
    const id = await newDraft(w);
    await fillAndSubmit(w, id);

    // nobody has an approved application yet, and the window is still a draft
    expect([rows(w.firm), rows(betaWho)]).toEqual([[], []]);
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    expect([rows(w.firm), rows(betaWho)]).toEqual([[], []]); // approved, but the window is a draft: hidden

    w.as({ accountId: authority.accountId, orgId: w.facilityId });
    await w.h.dispatch("openWindow", { windowId });
    expect(rows(w.firm)).toEqual([windowId]);
    expect(rows(betaWho)).toEqual([]);
    expect(windowPage(w.db(), betaWho, windowId, "2026-11-03")).toBeNull();
    expect(windowPage(w.db(), w.firm, windowId, "2026-11-03")).toMatchObject({ viewer: "firm" });
  });

});
