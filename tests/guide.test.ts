// M2-16: the walk-through guide's stages are computed from data only (docs/plan.md 6.1, section 8). Built through real commands.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { COMMANDS } from "@/lib/domain/commands";
import type { Db } from "@/lib/domain/types";
import { GUIDE_STAGE_COUNT, guideStages, namesWithRole } from "@/lib/domain/views/guide";
import { addStaff, bootstrapAdmin, newHarness, quickHash, setupFacility, setupFirm } from "./helpers";
import { emptyDb } from "@/lib/domain/schema";

afterEach(() => __resetLoaderForTests());

const states = (db: Db) => guideStages(db).map((s) => s.state);
const stage = (db: Db, n: number) => guideStages(db)[n - 1];

describe("guideStages", () => {
  it("always lists the twelve stages in order, with a title and who acts, even on an empty database", () => {
    const stages = guideStages(emptyDb("2026-11-03T05:00:00.000Z"));
    expect(stages).toHaveLength(GUIDE_STAGE_COUNT);
    expect(stages.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(stages.every((s) => s.title.length > 0 && s.actor.length > 0)).toBe(true);
  });

  it("empty database: stage 1 is next and links to set-up, everything else is not yet", () => {
    const db = emptyDb("2026-11-03T05:00:00.000Z");
    expect(states(db)).toEqual(["next", ...Array(11).fill("not_yet")]);
    expect(stage(db, 1)).toMatchObject({ state: "next", link: { href: "/setup" } });
  });

  it("after set-up stage 1 is done by the named admin and stage 2 is next", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h, { name: "Admin One" });
    const db = h.state()!.db;
    expect(states(db).slice(0, 3)).toEqual(["done", "next", "not_yet"]);
    expect(stage(db, 1).actor).toBe("Platform admin Admin One");
    expect(stage(db, 2)).toMatchObject({ state: "next", actor: "Platform admin Admin One", link: { href: "/admin/people" } });
  });

  it("walks stages 1 to 6 through next, naming who acts at each step", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    const db = () => h.state()!.db;

    await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs-pass") });
    expect(stage(db(), 2)).toMatchObject({ state: "done", actor: "MoD oversight Oversight One" });
    expect(stage(db(), 3)).toMatchObject({ state: "next", link: { href: "/register/facility" } });

    // a registered but unverified facility: a platform admin acts
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test", verify: false });
    expect(stage(db(), 3)).toMatchObject({ state: "next", actor: "Platform admin Admin One", link: { href: "/admin/verifications" } });
    expect(stage(db(), 3).detail).toContain("Proof Range A");

    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: f.facilityId, decision: "verify", note: "Checked by a person" });
    expect(stage(db(), 3)).toMatchObject({ state: "done", actor: "Facility owner Owner One of Proof Range A" });
    expect(stage(db(), 4)).toMatchObject({ state: "next", link: { href: "/facility/staff" } });
    expect(stage(db(), 4).actor).toContain("Owner One");

    // range authority appointed: now an admin confirms it
    h.as(f.ownerId, f.facilityId);
    await addStaff(h, "Authority One", "ra1@example.test", ["range_authority"]);
    expect(stage(db(), 4)).toMatchObject({ state: "next", actor: "Platform admin Admin One", link: { href: "/admin/verifications" } });
    expect(stage(db(), 4).detail).toContain("Authority One");
    const ra = db().memberships.find((m) => m.grants.some((g) => g.role === "range_authority"))!;
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.id, role: "range_authority", decision: "confirm" });
    expect(stage(db(), 4)).toMatchObject({ state: "done", actor: "Range authority Authority One" });
    expect(stage(db(), 5)).toMatchObject({ state: "next", link: { href: "/facility/tests" } });

    // a test, then a published checklist
    h.as(f.ownerId, f.facilityId);
    await h.dispatch("saveTest", { name: "Static firing", family: "rocket", trialHours: 1.5, setupHours: 2, signoffRoles: ["range_officer"] });
    expect(stage(db(), 5)).toMatchObject({ state: "next", link: { href: "/facility/checklist" } });
    await h.dispatch("editChecklistDraft", { lines: [{ name: "Trial plan", reason: "To plan the trial", type: "file", requirement: "required", stage: "apply", condition: { op: "always" }, visibleToRoles: [] }], questions: [] });
    await h.dispatch("publishChecklist", undefined);
    expect(stage(db(), 5)).toMatchObject({ state: "done" });
    expect(stage(db(), 6)).toMatchObject({ state: "next", link: { href: "/register/firm" } });

    // a firm: pending, verified without a product, then with one
    const firm = await setupFirm(h, admin, { name: "Alpha Defence Pvt Ltd", email: "firma@example.test", verify: false });
    expect(stage(db(), 6)).toMatchObject({ state: "next", actor: "Platform admin Admin One", link: { href: "/admin/verifications" } });
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("decideVerification", { orgId: firm.firmId, decision: "verify", note: "Checked by a person" });
    h.as(firm.accountId, firm.firmId);
    expect(stage(db(), 6)).toMatchObject({ state: "next", link: { href: "/firm/products" } });
    expect(stage(db(), 6).actor).toContain("Firm Admin A");
    await h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket", energetic: true });
    expect(states(db()).slice(0, 6)).toEqual(Array(6).fill("done"));
  });

  it("with stages 1 to 6 done and no application, stage 7 is next and names the firm admin; 8 to 12 are not yet", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    await h.dispatch("addPlatformMember", { name: "Oversight One", email: "mod1@example.test", role: "mod_oversight", passcode: await quickHash("initial-obs-pass") });
    const f = await setupFacility(h, admin, { name: "Proof Range A", email: "owner1@example.test" });
    await addStaff(h, "Authority One", "ra1@example.test", ["range_authority"]);
    const ra = h.state()!.db.memberships.find((m) => m.grants.some((g) => g.role === "range_authority"))!;
    h.as(admin.accountId, admin.orgId);
    await h.dispatch("confirmRoleGrant", { membershipId: ra.id, role: "range_authority", decision: "confirm" });
    h.as(f.ownerId, f.facilityId);
    await h.dispatch("saveTest", { name: "Static firing", family: "rocket", trialHours: 1.5, setupHours: 2, signoffRoles: ["range_officer"] });
    await h.dispatch("editChecklistDraft", { lines: [], questions: [] });
    await h.dispatch("publishChecklist", undefined);
    const firm = await setupFirm(h, admin);
    await h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket", energetic: true });
    expect(firm.firmId).toBeTruthy();

    const stages = guideStages(h.state()!.db);
    expect(stages.slice(0, 6).map((s) => s.state)).toEqual(Array(6).fill("done"));
    expect(stages.slice(6).map((s) => s.state)).toEqual(["next", ...Array(5).fill("not_yet")]);
    expect(stages[6]).toMatchObject({ actor: "Firm admin Firm Admin A of Alpha Defence Pvt Ltd", link: { href: "/facilities" } });
    expect(stages.slice(6).every((s) => s.actor.length > 0 && s.link)).toBe(true);
  });

  it("is read-only: it does not change the database it reads", async () => {
    const h = newHarness(COMMANDS);
    await bootstrapAdmin(h);
    const db = h.state()!.db;
    const before = JSON.stringify(db);
    guideStages(db);
    expect(JSON.stringify(db)).toBe(before);
  });

  it("namesWithRole lists only active holders of the role in that organisation", async () => {
    const h = newHarness(COMMANDS);
    const admin = await bootstrapAdmin(h);
    await h.dispatch("addPlatformMember", { name: "Admin Two", email: "admin2@example.test", role: "platform_admin", passcode: await quickHash("initial-two-pass") });
    expect(namesWithRole(h.state()!.db, admin.orgId, "platform_admin")).toEqual(["Admin One", "Admin Two"]);
    expect(namesWithRole(h.state()!.db, admin.orgId, "mod_oversight")).toEqual([]);
  });
});
