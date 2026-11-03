// Regression tests for the end-of-build review of M2 to M4 (docs/review-m2-m4.md).
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { allocate, DEFAULT_WEIGHTS } from "@/lib/core/scheduler";
import { setupFacility } from "./helpers";
import { emptyDb } from "@/lib/domain/schema";
import type { Db } from "@/lib/domain/types";
import { validateDb } from "@/lib/domain/validateDb";
import { guideStages } from "@/lib/domain/views/guide";
import { allocInputs } from "@/lib/domain/views/allocation";
import { ministryAggregates, median } from "@/lib/domain/views/ministry";
import { applicationPack } from "@/lib/domain/views/pack";
import { scheduleView } from "@/lib/domain/views/schedule";
import { appWorld, fillAndSubmit, newDraft } from "./appWorld";

afterEach(() => __resetLoaderForTests());

const NOW = "2026-11-03T05:00:00.000Z";
const stamp = (id: string, name = id): never => ({ accountId: id, name, orgId: "ORG-0001", orgName: "x", orgKind: "facility", roles: [] as string[], at: NOW }) as never;

// ---------- a hand-built database for the pure views ----------

function hand(): Db {
  const db = emptyDb(NOW);
  const acc = (id: string) => ({ id, name: id, email: `${id}@x.test`, createdAt: NOW, mustChangePasscode: false, disabled: false, passcode: { iterations: 1, saltB64: "", hashB64: "" } });
  const ver = { status: "verified", history: [] };
  const firm = (id: string, name: string, firmType = "startup") => ({ id, kind: "firm", name, firmType, verification: ver, evidenceDocIds: [], address: {}, signatory: {}, pan: "P" });
  db.accounts.push(acc("ACC-0001") as never, acc("ACC-0002") as never, acc("ACC-0003") as never);
  db.orgs.push(
    { id: "ORG-0001", kind: "facility", name: "Proof Range A", facilityKind: "proof_range", verification: ver, customRoles: [], batching: { calibres: ["122 mm"] } } as never,
    firm("ORG-0002", "Alpha Pvt Ltd") as never, firm("ORG-0003", "Beta Systems", "msme") as never
  );
  const grant = (role: string) => [{ role, status: "active", grantedBy: stamp("x"), grantedAt: NOW }];
  (db.memberships as unknown[]).push(
    { id: "MEM-0001", accountId: "ACC-0001", orgId: "ORG-0002", grants: grant("firm_admin"), createdAt: NOW },
    { id: "MEM-0002", accountId: "ACC-0002", orgId: "ORG-0003", grants: grant("firm_admin"), createdAt: NOW }
  );
  const app = (id: string, firmId: string, scheme: string | null) => ({
    id, firmId, facilityId: "ORG-0001", productId: "PRD-0001", testIds: ["TST-0001"], schemeLinkId: null,
    answers: { energeticItem: null, custom: {} }, status: "approved", openedStages: ["apply"], responses: {},
    schemeSnapshot: scheme ? { scheme, reference: "R" } : null, bound: { boundAt: NOW, versions: { platform: 0, owner: 0, facility: 0 }, facts: {}, lines: [] }, firmSnapshot: {}, productSnapshot: { name: "Motor" }, testSnapshot: [], submittedAt: "2026-11-01T05:00:00.000Z", approvedAt: "2026-11-02T05:00:00.000Z",
    decision: { kind: "approved", note: "", by: stamp("x"), at: "2026-11-02T05:00:00.000Z" },
    createdAt: NOW, createdBy: stamp("x"), updatedAt: NOW
  });
  db.applications.push(app("APP-0001", "ORG-0002", "idex") as never, app("APP-0002", "ORG-0003", null) as never);
  db.facilityTests.push({ id: "TST-0001", facilityId: "ORG-0001", name: "Static firing", family: "rocket", standards: [], signoffRoles: ["range_officer"], trialHours: 2, setupHours: 1, active: true } as never);
  db.products.push({ id: "PRD-0001", firmId: "ORG-0002", name: "Motor" } as never);
  const sr = (id: string, firmId: string, applicationId: string, at: string) => ({
    id, windowId: "WIN-0001", facilityId: "ORG-0001", applicationId, testId: "TST-0001", firmId, productId: "PRD-0001", calibre: "122 mm",
    milestone: { claimed: false, status: "none" }, createdAt: at, createdBy: stamp("x")
  });
  db.slotRequests.push(sr("SLR-0001", "ORG-0002", "APP-0001", "2026-11-03T01:00:00.000Z") as never, sr("SLR-0002", "ORG-0003", "APP-0002", "2026-11-03T02:00:00.000Z") as never);
  const win = {
    id: "WIN-0001", facilityId: "ORG-0001", quarter: "Q4 FY2026-27", days: ["2027-01-12", "2027-01-13"], dayHours: 8, closesOn: "2027-01-05",
    status: "published", proposals: [], bumps: [], createdAt: NOW, createdBy: stamp("x"), updatedAt: NOW
  } as unknown as Db["windows"][number];
  db.windows.push(win);
  db.priorityRules.push({ facilityId: "ORG-0001", version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true, note: "", createdAt: NOW, createdBy: null });
  return db;
}

/** Bumps SLR-0002 and publishes a run in which it stays out. */
function publishWithBump(db: Db): void {
  const win = db.windows[0];
  win.bumps.push({ seq: 1, requestId: "SLR-0002", action: "bump", reason: "Secret service trial", by: stamp("ACC-0003", "Authority One"), at: NOW });
  const inputs = allocInputs(db, win);
  const rule = { version: 1, weights: DEFAULT_WEIGHTS, perFirmCap: null, batching: true };
  win.proposals.push({ no: 1, ruleVersion: 1, asOf: win.closesOn, inputs, excluded: ["SLR-0002"], bumpSeqAtRun: 1, result: allocate(win, inputs, rule, win.closesOn, ["SLR-0002"]), by: stamp("ACC-0003"), at: NOW });
  win.publishedProposalNo = 1;
}

describe("review: another firm's bump reason stays private in the published schedule", () => {
  it("a firm sees that another firm was bumped but not why; its own reason and staff see it", () => {
    const db = hand();
    publishWithBump(db);
    const alpha = scheduleView(db, { accountId: "ACC-0001", orgId: "ORG-0002" }, "WIN-0001", "2026-11-03")!;
    const run = alpha.runs[0];
    expect(run.bumpedAtRun).toHaveLength(1);
    expect(run.bumpedAtRun[0]).toMatchObject({ own: false, reason: "" });
    expect(run.bumpedAtRun[0].item).toBe("Firm 2 · Static firing · 122 mm");
    expect(JSON.stringify(alpha)).not.toContain("Secret service trial");
    const beta = scheduleView(db, { accountId: "ACC-0002", orgId: "ORG-0003" }, "WIN-0001", "2026-11-03")!;
    expect(beta.runs[0].bumpedAtRun[0]).toMatchObject({ own: true, reason: "Secret service trial" });
  });
});

describe("review: a restricted request reply is hidden whole from the printable pack", () => {
  it("staff without the request's role get no reply text or files; the firm and the role holder do", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    await fillAndSubmit(w, id);
    w.as(w.op);
    await w.h.dispatch("approveApplication", { applicationId: id });
    w.as(w.so);
    const { requestId } = await w.h.dispatch("raiseRequest", { applicationId: id, what: "Propellant data", why: "Safety review", dueDate: "2099-01-01", responseType: "text", visibleToRoles: ["safety_officer"] });
    w.as(w.firm);
    await w.h.dispatch("respondToRequest", { requestId, text: "The grain is 40 kg of AP." });

    const text = (who: { accountId: string; orgId: string }) => {
      const pack = applicationPack(w.db(), who, id);
      expect(pack.status).toBe("ok");
      return pack.status === "ok" ? pack.requests[0].messages.map((m) => `${m.kind}:${m.text}|${m.restricted ?? ""}`).join("\n") : "";
    };
    expect(text(w.op)).not.toContain("40 kg");
    expect(text(w.op)).toMatch(/response:\|Restricted to: Safety officer/);
    expect(text(w.so)).toContain("40 kg");
    expect(text(w.firm)).toContain("40 kg");
  });
});

describe("review: the guide does not name a draft", () => {
  it("shows no application id or firm for a draft application", async () => {
    const w = await appWorld();
    const id = await newDraft(w);
    const stage = guideStages(w.db()).find((s) => s.n === 7)!;
    expect(`${stage.actor} ${stage.detail} ${stage.link?.href}`).not.toContain(id);
    expect(`${stage.actor} ${stage.detail}`).not.toContain("Alpha");
  });
});

describe("review: a foreign facility cannot tell a draft from a missing or submitted application", () => {
  it("answers forbidden for a draft of another facility, like any other application of that facility", async () => {
    const w = await appWorld();
    const draft = await newDraft(w);
    // a second facility, verified, whose owner has the capability but not this application
    const other = await setupFacility(w.h, w.admin, { name: "Lab B", email: "ownerb@example.test", kind: "lab" });
    w.as({ accountId: other.ownerId, orgId: other.facilityId });
    await expect(w.h.dispatch("raiseRequest", { applicationId: draft, what: "x", why: "y", dueDate: "2099-01-01", responseType: "text" })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("review: validateDb covers applications, requests, windows, slot requests and records", () => {
  const fresh = () => { const d = hand(); publishWithBump(d); return JSON.parse(JSON.stringify(d)) as Db; };
  // the hand-built accounts and facility are not full records; only the checks of the M3/M4 collections are in question here
  const related = (db: Db) => validateDb(db).filter((m) => /^(Application|Request|Window|Slot request|Record) /.test(m));
  const msgs = (db: unknown) => related(db as Db).join(" | ");

  it("accepts the hand-built database and refuses each malformed piece without throwing", () => {
    expect(related(fresh())).toEqual([]);
    const bad: [string, (db: Db) => void, RegExp][] = [
      ["application without responses", (db) => { delete (db.applications[0] as unknown as Record<string, unknown>).responses; }, /Application APP-0001: its answers or responses/],
      ["submitted application without snapshots", (db) => { delete db.applications[0].bound; }, /APP-0001: it was submitted but its fixed checklist/],
      ["application with bad status", (db) => { (db.applications[0] as unknown as Record<string, unknown>).status = "bogus"; }, /APP-0001: its tests, stages or status/],
      ["window without bumps", (db) => { delete (db.windows[0] as unknown as Record<string, unknown>).bumps; }, /Window WIN-0001: its proposals or bumps are missing/],
      ["window with no days", (db) => { db.windows[0].days = []; }, /Window WIN-0001: its quarter, days/],
      ["published window without its proposal", (db) => { db.windows[0].publishedProposalNo = 3; }, /published but the published proposal does not exist/],
      ["bad proposal", (db) => { db.windows[0].proposals.push({ no: 7 } as never); }, /proposal 2 is not valid/],
      ["bump out of order", (db) => { db.windows[0].bumps.push({ seq: 2, requestId: "SLR-0001", action: "bump", reason: "r", by: stamp("a"), at: NOW }, { seq: 1, requestId: "SLR-0001", action: "reinstate", reason: "r", by: stamp("a"), at: NOW }); }, /bump entry 3 is not valid/],
      ["slot request without milestone", (db) => { delete (db.slotRequests[0] as unknown as Record<string, unknown>).milestone; }, /Slot request SLR-0001: its milestone claim/],
      ["slot request for a missing window", (db) => { db.slotRequests[0].windowId = "WIN-0009"; }, /Slot request SLR-0001: its window/],
      ["request without a thread", (db) => { db.docRequests.push({ id: "REQ-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0001", what: "w", why: "y", dueDate: "2027-01-01", status: "open", required: true, visibleToRoles: [], raisedBy: stamp("a") } as never); db.counters.REQ = 1; }, /Request REQ-0001: its thread is not valid/],
      ["record with a bad file", (db) => { db.records.push({ id: "REC-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0001", testId: "TST-0001", date: "2027-01-12", names: { firm: "a", facility: "b", product: "c", test: "d" }, requiredSignoffs: [], signoffs: [], verifications: [], files: [{ nope: 1 }] } as never); db.counters.REC = 1; }, /Record REC-0001: a file is not valid/],
      ["sealed record without a result", (db) => { db.records.push({ id: "REC-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0001", testId: "TST-0001", date: "2027-01-12", names: { firm: "a", facility: "b", product: "c", test: "d" }, requiredSignoffs: [], signoffs: [], verifications: [], files: [], seal: { digest: "d", signature: "s", keyId: "k", signedAt: NOW, instanceId: "i" } } as never); db.counters.REC = 1; }, /sealed but has no result/]
    ];
    for (const [name, mutate, want] of bad) {
      const db = fresh();
      mutate(db);
      expect(() => validateDb(db), name).not.toThrow();
      expect(msgs(db), name).toMatch(want);
    }
  });
});

// ---------- tests/ministry.test.ts cases of M4-11 ----------

describe("ministryAggregates (M4-11)", () => {
  const Q4 = "Q4 FY2026-27";

  it("an empty database has no proof range and no figures", () => {
    const m = ministryAggregates(emptyDb(NOW), Q4, NOW);
    expect(m.hasProofRange).toBe(false);
    expect(m.demand.rows).toEqual([]);
    expect(m.slotRequestTotal).toBe(0);
    expect(m.sealed.total).toBe(0);
  });

  it("two requests: each facility and scheme is counted once, own initiative is named", () => {
    const m = ministryAggregates(hand(), Q4, NOW);
    expect(m.demand.rows).toMatchObject([{ facility: "Proof Range A", windows: 1, requests: 2, allocation: "not_allocated", placed: null }]);
    expect(m.requestsByScheme).toEqual(expect.arrayContaining([{ label: "iDEX", count: 1 }, { label: "Own initiative", count: 1 }]));
    expect(m.requestsByFirmType.reduce((n, r) => n + r.count, 0)).toBe(2);
  });

  it("lists a bump with its reason and the firm's name, for oversight", () => {
    const db = hand();
    publishWithBump(db);
    const m = ministryAggregates(db, Q4, NOW);
    expect(m.bumps).toMatchObject([{ seq: 1, action: "bump", reason: "Secret service trial", firm: "Beta Systems", by: "Authority One" }]);
    expect(m.demand.rows[0]).toMatchObject({ allocation: "published", placed: 1, waitlisted: 0, unmet: 1 });
  });

  it("counts a sealed record in the quarter of its trial date, not the day it was sealed", () => {
    const db = hand();
    db.records.push({
      id: "REC-0001", applicationId: "APP-0001", firmId: "ORG-0002", facilityId: "ORG-0001", testId: "TST-0001", date: "2027-01-12",
      names: { firm: "Alpha Pvt Ltd", facility: "Proof Range A", product: "Motor", test: "Static firing" }, requiredSignoffs: [], signoffs: [], verifications: [], files: [],
      seal: { digest: "d", signature: "s", keyId: "k", signedAt: "2026-11-03T05:00:00.000Z", instanceId: "i", alg: "Ed25519", payloadVersion: 2, dev: true }
    } as never);
    expect(ministryAggregates(db, Q4, NOW).sealed).toEqual({ total: 1, byFacility: [{ label: "Proof Range A", count: 1 }] });
    expect(ministryAggregates(db, "Q3 FY2026-27", NOW).sealed.total).toBe(0);
  });

  it("lists a verified proof range with no window in the quarter", () => {
    const m = ministryAggregates(hand(), "Q1 FY2027-28", NOW);
    expect(m.rangesWithoutWindow).toEqual([{ facilityId: "ORG-0001", facility: "Proof Range A" }]);
    expect(m.demand.rows).toEqual([]);
  });

  it("the median of 1, 3 and 10 days is 3; of an even count, the mean of the middle two", () => {
    expect(median([10, 1, 3])).toBe(3);
    expect(median([1, 2])).toBe(1.5);
    expect(median([])).toBeNull();
  });
});

