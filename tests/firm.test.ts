// M2-13 and M2-14: a firm's documents, profile, scheme links and products through the real dispatcher on fake-indexeddb,
// the document status rule, the firm overview, and the rule that one firm can neither read nor change another's data.
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { __resetLoaderForTests } from "@/lib/client/idb";
import { daysToExpiry, documentStatus, EXPIRY_LEAD_DAYS } from "@/lib/core/docStatus";
import { COMMANDS } from "@/lib/domain/commands";
import { EXPIRY_BEFORE_ISSUE_MESSAGE, VERIFIED_IDENTITY_MESSAGE } from "@/lib/domain/commands/firm";
import { UNCLASSIFIED_REQUIRED_MESSAGE } from "@/lib/domain/files";
import type { Db } from "@/lib/domain/types";
import { DB_VALIDATOR_OPTS, validateDb } from "@/lib/domain/validateDb";
import { visibleAudit } from "@/lib/domain/views/audit";
import {
  documentRows, documentsNeedingAttention, energeticWords, expiryWords, firmOverview, firmProfile, productRows, schemeLinkRows, viewerFirm
} from "@/lib/domain/views/firm";
import { bootstrapAdmin, fileInput, newHarness, setupFacility, setupFirm } from "./helpers";

afterEach(() => __resetLoaderForTests());

const TODAY = "2026-11-03"; // the harness clock is 2026-11-03T05:00Z, which is 10:30 on 3 Nov in India

async function world() {
  const h = newHarness(COMMANDS);
  const admin = await bootstrapAdmin(h);
  const a = await setupFirm(h, admin, { name: "Alpha Defence Pvt Ltd", email: "firma@example.test", verify: false });
  const b = await setupFirm(h, admin, { name: "Beta Systems", email: "firmb@example.test", verify: false });
  const db = () => h.state()!.db as Db;
  const asA = () => h.as(a.accountId, a.firmId);
  const asB = () => h.as(b.accountId, b.firmId);
  const viewer = (f: { accountId: string; firmId: string }) => ({ accountId: f.accountId, orgId: f.firmId });
  asA();
  return { h, db, admin, a, b, asA, asB, viewer };
}
type World = Awaited<ReturnType<typeof world>>;

describe("documentStatus (plan 3.3)", () => {
  const status = (expiryDate: string | undefined, lead?: number) => documentStatus({ expiryDate }, TODAY, lead);

  it("has no expiry without an expiry date", () => {
    expect(status(undefined)).toBe("no_expiry");
    expect(documentStatus({ expiryDate: null }, TODAY)).toBe("no_expiry");
    expect(documentStatus({}, TODAY)).toBe("no_expiry");
  });

  it("is expired from the day after the expiry date, and expiring on the expiry date itself", () => {
    expect(status("2026-11-02")).toBe("expired");
    expect(status("2020-01-01")).toBe("expired");
    expect(status("2026-11-03")).toBe("expiring"); // expires today: still usable today
  });

  it("is expiring up to and including 30 days ahead, and valid from day 31", () => {
    expect(EXPIRY_LEAD_DAYS).toBe(30);
    expect(status("2026-12-03")).toBe("expiring"); // today + 30
    expect(status("2026-12-04")).toBe("valid");    // today + 31
    expect(status("2027-06-01")).toBe("valid");
  });

  it("takes another lead time, and crosses month and year ends", () => {
    expect(status("2026-11-10", 7)).toBe("expiring");
    expect(status("2026-11-11", 7)).toBe("valid");
    expect(status("2026-11-10", 0)).toBe("valid");
    expect(documentStatus({ expiryDate: "2027-01-05" }, "2026-12-31", 5)).toBe("expiring");
    expect(documentStatus({ expiryDate: "2027-01-06" }, "2026-12-31", 5)).toBe("valid");
  });

  it("counts whole days to the expiry date", () => {
    expect(daysToExpiry({ expiryDate: "2026-11-03" }, TODAY)).toBe(0);
    expect(daysToExpiry({ expiryDate: "2026-11-13" }, TODAY)).toBe(10);
    expect(daysToExpiry({ expiryDate: "2026-10-30" }, TODAY)).toBe(-4);
    expect(daysToExpiry({}, TODAY)).toBeNull();
    expect(expiryWords({ status: "expired", days: -4 })).toBe("Expired 4 days ago");
    expect(expiryWords({ status: "expired", days: -1 })).toBe("Expired 1 day ago");
    expect(expiryWords({ status: "expiring", days: 0 })).toBe("Expires today");
    expect(expiryWords({ status: "expiring", days: 12 })).toBe("Expires in 12 days");
    expect(expiryWords({ status: "no_expiry", days: null })).toBe("No expiry date");
  });
});

describe("addFirmDocument: the profile is not a gate", () => {
  it("a pending firm with nothing but a file and a type can add a document (no dates, number, issuer or title)", async () => {
    const w = await world();
    const r = await w.h.dispatch("addFirmDocument", { type: "udyam", file: await fileInput("udyam.pdf", "udyam bytes") });
    expect(r).toEqual({ documentId: "DOC-0003" }); // DOC-0001 and DOC-0002 are the two firms' registration evidence
    expect(w.db().orgs.find((o) => o.id === w.a.firmId)!.verification.status).toBe("pending");
    const doc = w.db().firmDocuments.find((d) => d.id === r.documentId)!;
    expect(doc).toMatchObject({ firmId: w.a.firmId, type: "udyam", title: "Udyam (MSME) registration", archived: false, createdBy: { name: "Firm Admin A" }, file: { name: "udyam.pdf" } });
    expect(doc).not.toHaveProperty("expiryDate");
    expect(doc).not.toHaveProperty("issueDate");
    const row = documentRows(w.db(), w.viewer(w.a), TODAY).find((x) => x.id === r.documentId)!;
    expect(row).toMatchObject({ status: "no_expiry", days: null, number: null, issuer: null });
    expect(w.db().audit.at(-1)).toMatchObject({ action: "document.added", scope: { firmId: w.a.firmId }, actor: { name: "Firm Admin A" }, params: { document: "Udyam (MSME) registration" } });
  });

  it("records the dates, number, issuer and title it is given, and shows each status", async () => {
    const w = await world();
    await expect(w.h.dispatch("addFirmDocument", { type: "iso9001", title: "x", file: undefined as never })).rejects.toMatchObject({ code: "invalid", message: "A file is missing." });

    const f = async (n: string) => fileInput(`${n}.pdf`, `${n} bytes`);
    await w.h.dispatch("addFirmDocument", { type: "iso9001", title: "ISO 9001", number: "Q-77", issuer: "Certifier", issueDate: "2025-01-01", expiryDate: "2026-10-30", file: await f("iso") });
    await w.h.dispatch("addFirmDocument", { type: "dpiit", title: "DPIIT", expiryDate: "2026-11-20", file: await f("dpiit") });
    await w.h.dispatch("addFirmDocument", { type: "peso_licence", title: "PESO", expiryDate: "2027-05-01", file: await f("peso") });
    await w.h.dispatch("addFirmDocument", { type: "other", title: "Brochure", file: await f("brochure") });

    const rows = documentRows(w.db(), w.viewer(w.a), TODAY);
    const by = Object.fromEntries(rows.map((r) => [r.title, r]));
    expect(by["ISO 9001"]).toMatchObject({ status: "expired", days: -4, number: "Q-77", issuer: "Certifier", issueDate: "2025-01-01", expiryDate: "2026-10-30" });
    expect(by.DPIIT).toMatchObject({ status: "expiring", days: 17 });
    expect(by.PESO).toMatchObject({ status: "valid" });
    expect(by.Brochure).toMatchObject({ status: "no_expiry" });
    expect(documentsNeedingAttention(rows).map((r) => r.title)).toEqual(["ISO 9001", "DPIIT"]);
  });

  it("refuses an expiry before the issue date, a bad date, an unknown type, a title that is too long, and a file without the unclassified tick", async () => {
    const w = await world();
    const file = await fileInput("a.pdf", "a");
    await expect(w.h.dispatch("addFirmDocument", { type: "pan", issueDate: "2026-05-01", expiryDate: "2026-04-30", file })).rejects.toMatchObject({ code: "invalid", message: EXPIRY_BEFORE_ISSUE_MESSAGE });
    await expect(w.h.dispatch("addFirmDocument", { type: "pan", expiryDate: "2026-02-30", file })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/expiry date must be a date/) });
    await expect(w.h.dispatch("addFirmDocument", { type: "toString" as "pan", file })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/Choose what kind/) });
    await expect(w.h.dispatch("addFirmDocument", { type: "pan", title: "x".repeat(121), file })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("addFirmDocument", { type: "pan", file: { ...file, unclassified: false } })).rejects.toMatchObject({ code: "invalid", message: UNCLASSIFIED_REQUIRED_MESSAGE });
    expect(w.db().firmDocuments).toHaveLength(2); // only the two registration documents
  });

  it("a replacement is a new document with replacesDocId; the old one is archived; both are audited", async () => {
    const w = await world();
    const first = await w.h.dispatch("addFirmDocument", { type: "iso9001", title: "ISO 9001", expiryDate: "2026-10-30", file: await fileInput("iso-old.pdf", "old") });
    const next = await w.h.dispatch("addFirmDocument", { type: "iso9001", title: "ISO 9001", expiryDate: "2027-10-30", file: await fileInput("iso-new.pdf", "new"), replacesDocId: first.documentId });
    const d = w.db();
    expect(d.firmDocuments.find((x) => x.id === first.documentId)).toMatchObject({ archived: true });
    expect(d.firmDocuments.find((x) => x.id === next.documentId)).toMatchObject({ archived: false, replacesDocId: first.documentId });
    expect(d.audit.slice(-2).map((e) => e.action)).toEqual(["document.added", "document.archived"]);
    const rows = documentRows(d, w.viewer(w.a), TODAY);
    expect(rows.find((r) => r.id === next.documentId)).toMatchObject({ status: "valid", replacesTitle: "ISO 9001", archived: false });
    expect(rows.at(-1)).toMatchObject({ id: first.documentId, archived: true }); // archived documents are listed last
    // the old one cannot be replaced twice
    await expect(w.h.dispatch("addFirmDocument", { type: "iso9001", file: await fileInput("iso3.pdf", "3"), replacesDocId: first.documentId }))
      .rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("addFirmDocument", { type: "iso9001", file: await fileInput("iso4.pdf", "4"), replacesDocId: "DOC-0099" })).rejects.toMatchObject({ code: "not_found" });
    expect(validateDb(d, DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("replacing registration evidence of a firm that is not verified points the evidence at the new file; once verified it does not", async () => {
    const w = await world();
    const evidenceId = (w.db().orgs.find((o) => o.id === w.a.firmId) as { evidenceDocIds: string[] }).evidenceDocIds[0];
    const r = await w.h.dispatch("addFirmDocument", { type: "pan", file: await fileInput("pan-clear.pdf", "clearer scan"), replacesDocId: evidenceId });
    expect((w.db().orgs.find((o) => o.id === w.a.firmId) as { evidenceDocIds: string[] }).evidenceDocIds).toEqual([r.documentId]);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);

    w.h.as(w.admin.accountId, w.admin.orgId);
    await w.h.dispatch("decideVerification", { orgId: w.a.firmId, decision: "verify", note: "ok" });
    w.asA();
    const again = await w.h.dispatch("addFirmDocument", { type: "pan", file: await fileInput("pan-3.pdf", "third scan"), replacesDocId: r.documentId });
    expect((w.db().orgs.find((o) => o.id === w.a.firmId) as { evidenceDocIds: string[] }).evidenceDocIds).toEqual([r.documentId]); // what the admin checked stays on record
    expect(again.documentId).toBeTruthy();
  });

  it("a document can belong to the firm's own product only", async () => {
    const w = await world();
    const mine = await w.h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket motor", energetic: true });
    w.asB();
    const theirs = await w.h.dispatch("saveProduct", { name: "Ground sensor", category: "Sensor", energetic: false });
    w.asA();
    const ok = await w.h.dispatch("addFirmDocument", { type: "drawing", file: await fileInput("d.pdf", "d"), productId: mine.productId });
    expect(w.db().firmDocuments.find((d) => d.id === ok.documentId)).toMatchObject({ productId: mine.productId });
    expect(documentRows(w.db(), w.viewer(w.a), TODAY).find((r) => r.id === ok.documentId)!.productName).toBe("Rocket motor demonstrator");
    await expect(w.h.dispatch("addFirmDocument", { type: "drawing", file: await fileInput("e.pdf", "e"), productId: theirs.productId })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("archiveFirmDocument", () => {
  it("archives once, audits it, and keeps the document readable", async () => {
    const w = await world();
    const r = await w.h.dispatch("addFirmDocument", { type: "other", title: "Old brochure", file: await fileInput("b.pdf", "b") });
    await w.h.dispatch("archiveFirmDocument", { id: r.documentId });
    expect(w.db().firmDocuments.find((d) => d.id === r.documentId)).toMatchObject({ archived: true });
    expect(w.db().audit.at(-1)).toMatchObject({ action: "document.archived", params: { document: "Old brochure" } });
    expect(documentRows(w.db(), w.viewer(w.a), TODAY).find((x) => x.id === r.documentId)).toMatchObject({ archived: true });
    await expect(w.h.dispatch("archiveFirmDocument", { id: r.documentId })).rejects.toMatchObject({ code: "not_allowed_in_state" });
    await expect(w.h.dispatch("archiveFirmDocument", { id: "DOC-0099" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("another firm can neither read nor change a firm's data", () => {
  async function filled(w: World) {
    const doc = await w.h.dispatch("addFirmDocument", { type: "sanction_letter", title: "Sanction letter", number: "SL-9", file: await fileInput("sanction.pdf", "alpha sanction bytes") });
    const product = await w.h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket motor", energetic: true });
    const link = await w.h.dispatch("saveSchemeLink", { scheme: "idex", reference: "IDEX/77", sanctionDocId: doc.documentId, productIds: [product.productId] });
    return { doc, product, link };
  }

  it("the views of firm B show nothing of firm A, and firm A's file fingerprint appears nowhere in them", async () => {
    const w = await world();
    const { doc } = await filled(w);
    const sha = w.db().firmDocuments.find((d) => d.id === doc.documentId)!.file.sha256;
    w.asB();
    const v = w.viewer(w.b);
    const seen = JSON.stringify({ docs: documentRows(w.db(), v, TODAY), products: productRows(w.db(), v), links: schemeLinkRows(w.db(), v), overview: firmOverview(w.db(), v, TODAY), profile: firmProfile(w.db(), v) });
    expect(seen).not.toContain(sha);
    expect(seen).not.toContain("Sanction letter");
    expect(seen).not.toContain("Rocket motor demonstrator");
    expect(seen).not.toContain("IDEX/77");
    expect(documentRows(w.db(), v, TODAY).map((r) => r.title)).toEqual(["PAN"]); // its own registration evidence only
    expect(productRows(w.db(), v)).toEqual([]);
    expect(schemeLinkRows(w.db(), v)).toEqual([]);
  });

  it("only a firm admin acting for the firm reaches the views: signed out, a facility, and a firm admin acting for another firm get nothing", async () => {
    const w = await world();
    await filled(w);
    const f = await setupFacility(w.h, w.admin, { name: "Proof Range A", email: "owner-a@example.test" });
    for (const viewer of [null, undefined, { accountId: f.ownerId, orgId: f.facilityId }, { accountId: w.b.accountId, orgId: w.a.firmId }, { accountId: w.a.accountId, orgId: null }, { accountId: w.admin.accountId, orgId: w.admin.orgId }]) {
      expect(viewerFirm(w.db(), viewer), JSON.stringify(viewer)).toBeNull();
      expect(documentRows(w.db(), viewer, TODAY)).toEqual([]);
      expect(productRows(w.db(), viewer)).toEqual([]);
      expect(schemeLinkRows(w.db(), viewer)).toEqual([]);
      expect(firmOverview(w.db(), viewer, TODAY)).toBeNull();
    }
  });

  it("firm B cannot archive, replace, link or edit firm A's records, and nothing changes", async () => {
    const w = await world();
    const { doc, product, link } = await filled(w);
    w.asB();
    const before = w.h.state()!.db;
    await expect(w.h.dispatch("archiveFirmDocument", { id: doc.documentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("addFirmDocument", { type: "sanction_letter", file: await fileInput("x.pdf", "x"), replacesDocId: doc.documentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("saveProduct", { id: product.productId, name: "Taken over", category: "x", energetic: null })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("saveSchemeLink", { id: link.schemeLinkId, scheme: "tdf", reference: "X" })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "tdf", reference: "TDF/1", sanctionDocId: doc.documentId })).rejects.toMatchObject({ code: "not_found" });
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "tdf", reference: "TDF/1", productIds: [product.productId] })).rejects.toMatchObject({ code: "not_found" });
    expect(w.h.state()!.db).toBe(before);
  });

  it("a firm admin acting for another firm's id, a facility owner and a platform admin are forbidden from every firm command", async () => {
    const w = await world();
    const { doc, product } = await filled(w);
    const f = await setupFacility(w.h, w.admin, { name: "Proof Range A", email: "owner-a@example.test" });
    const calls: [string, unknown][] = [
      ["updateFirmProfile", { name: "Hijacked" }],
      ["addFirmDocument", { type: "other", file: await fileInput("z.pdf", "z") }],
      ["archiveFirmDocument", { id: doc.documentId }],
      ["saveSchemeLink", { scheme: "idex", reference: "R" }],
      ["saveProduct", { id: product.productId, name: "Taken", category: "c", energetic: null }]
    ];
    const actors: [string, string][] = [[w.b.accountId, w.a.firmId], [f.ownerId, f.facilityId], [f.ownerId, w.a.firmId], [w.admin.accountId, w.admin.orgId]];
    const before = w.h.state()!.db;
    for (const [name, input] of calls) {
      for (const [acc, org] of actors) {
        w.h.as(acc, org);
        await expect((w.h.dispatch as unknown as (n: string, i: unknown) => Promise<unknown>)(name, input), `${name} as ${acc} for ${org}`).rejects.toMatchObject({ code: "forbidden" });
      }
    }
    expect(w.h.state()!.db).toBe(before);
  });
});

describe("updateFirmProfile", () => {
  it("a pending firm edits its identity; a CIN can be added and removed; the PAN is upper-cased; the change is audited", async () => {
    const w = await world();
    await w.h.dispatch("updateFirmProfile", { cin: "u12345mh2020ptc000001", gst: "27abcde1234f1z5", pan: "abcde1234f", name: "Alpha Defence Private Limited" });
    let firm = w.db().orgs.find((o) => o.id === w.a.firmId) as { name: string; cin?: string; gst?: string; pan: string };
    expect(firm).toMatchObject({ name: "Alpha Defence Private Limited", cin: "U12345MH2020PTC000001", gst: "27ABCDE1234F1Z5", pan: "ABCDE1234F" });
    await w.h.dispatch("updateFirmProfile", { cin: "" });
    firm = w.db().orgs.find((o) => o.id === w.a.firmId) as typeof firm;
    expect(firm).not.toHaveProperty("cin");
    expect(firm.gst).toBe("27ABCDE1234F1Z5"); // only the fields sent change
    expect(w.db().audit.filter((e) => e.action === "firm.profile_updated").map((e) => e.scope)).toEqual([{ firmId: w.a.firmId }, { firmId: w.a.firmId }]);
  });

  it("changes type to other with its text, back again, and the address and signatory; bad input is refused", async () => {
    const w = await world();
    await w.h.dispatch("updateFirmProfile", { firmType: "other", firmTypeOther: "Research trust", signatory: { name: "New Signatory", designation: "Trustee", email: "S@Example.test" }, address: { line1: "1 New Road", city: "Delhi", state: "Delhi", pin: "110001" } });
    let firm = w.db().orgs.find((o) => o.id === w.a.firmId) as { firmType: string; firmTypeOther?: string; signatory: { email?: string }; address: { city: string } };
    expect(firm).toMatchObject({ firmType: "other", firmTypeOther: "Research trust", signatory: { email: "s@example.test" }, address: { city: "Delhi" } });
    await w.h.dispatch("updateFirmProfile", { firmType: "msme" });
    firm = w.db().orgs.find((o) => o.id === w.a.firmId) as typeof firm;
    expect(firm.firmType).toBe("msme");
    expect(firm).not.toHaveProperty("firmTypeOther");
    await expect(w.h.dispatch("updateFirmProfile", { firmType: "other" })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/Firm type is required/) });
    await expect(w.h.dispatch("updateFirmProfile", { firmType: "spaceship" as "msme" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("updateFirmProfile", { address: { line1: "x", city: "y", state: "z", pin: "12" } })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/PIN/) });
    await expect(w.h.dispatch("updateFirmProfile", { name: "  " })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("updateFirmProfile", { pan: "" })).rejects.toMatchObject({ code: "invalid" });
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("is read-only once verified; after a rejection it can be edited again and resubmitted with the history kept", async () => {
    const w = await world();
    w.h.as(w.admin.accountId, w.admin.orgId);
    await w.h.dispatch("decideVerification", { orgId: w.a.firmId, decision: "reject", note: "PAN document unreadable" });
    w.asA();
    expect(firmProfile(w.db(), w.viewer(w.a))).toMatchObject({ editable: true, rejected: true });
    await w.h.dispatch("updateFirmProfile", { pan: "ZZZZZ9999Z" });
    await w.h.dispatch("resubmitRegistration", { note: "Corrected the PAN" });
    w.h.as(w.admin.accountId, w.admin.orgId);
    await w.h.dispatch("decideVerification", { orgId: w.a.firmId, decision: "verify", note: "Checked" });
    w.asA();
    expect(firmProfile(w.db(), w.viewer(w.a))).toMatchObject({ editable: false, rejected: false });
    await expect(w.h.dispatch("updateFirmProfile", { name: "Renamed" })).rejects.toMatchObject({ code: "not_allowed_in_state", message: VERIFIED_IDENTITY_MESSAGE });
    expect((w.db().orgs.find((o) => o.id === w.a.firmId) as { verification: { history: { kind: string }[] } }).verification.history.map((e) => e.kind)).toEqual(["registered", "rejected", "resubmitted", "verified"]);
  });
});

describe("saveSchemeLink", () => {
  it("links a scheme with the sanction letter and products, edits it, and clears optional fields", async () => {
    const w = await world();
    const doc = await w.h.dispatch("addFirmDocument", { type: "sanction_letter", title: "Sanction letter", file: await fileInput("s.pdf", "s") });
    const p1 = await w.h.dispatch("saveProduct", { name: "Rocket motor demonstrator", category: "Rocket motor", energetic: true });
    const p2 = await w.h.dispatch("saveProduct", { name: "Ground sensor", category: "Sensor", energetic: false });
    const link = await w.h.dispatch("saveSchemeLink", { scheme: "idex", reference: " IDEX/2026/01 ", endDate: "2027-03-31", sanctionDocId: doc.documentId, productIds: [p1.productId, p1.productId] });
    expect(link).toEqual({ schemeLinkId: "SCH-0001" });
    expect(w.db().schemeLinks[0]).toMatchObject({ firmId: w.a.firmId, scheme: "idex", reference: "IDEX/2026/01", endDate: "2027-03-31", sanctionDocId: doc.documentId, productIds: [p1.productId] });
    expect(schemeLinkRows(w.db(), w.viewer(w.a))[0]).toMatchObject({ schemeName: "iDEX", funded: true, sanctionDocTitle: "Sanction letter", productNames: ["Rocket motor demonstrator"] });

    await w.h.dispatch("saveSchemeLink", { id: link.schemeLinkId, scheme: "tdf", reference: "TDF/9", productIds: [p2.productId] });
    expect(w.db().schemeLinks).toHaveLength(1);
    expect(w.db().schemeLinks[0]).toMatchObject({ scheme: "tdf", reference: "TDF/9", productIds: [p2.productId] });
    expect(w.db().schemeLinks[0]).not.toHaveProperty("endDate");
    expect(w.db().schemeLinks[0]).not.toHaveProperty("sanctionDocId");
    expect(w.db().audit.filter((e) => e.action === "scheme_link.saved").map((e) => e.params)).toEqual([{ scheme: "iDEX" }, { scheme: "TDF" }]);
  });

  it("refuses own initiative, an unknown scheme, a missing reference and a bad date", async () => {
    const w = await world();
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "own" as "idex", reference: "R" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "toString" as "idex", reference: "R" })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "idex", reference: " " })).rejects.toMatchObject({ code: "invalid", message: expect.stringMatching(/Sanction reference is required/) });
    await expect(w.h.dispatch("saveSchemeLink", { scheme: "idex", reference: "R", endDate: "soon" })).rejects.toMatchObject({ code: "invalid" });
    expect(w.db().schemeLinks).toEqual([]);
  });
});

describe("saveProduct (M2-14)", () => {
  it("adds, edits, archives and brings back a product; ids are never reused; every save is audited", async () => {
    const w = await world();
    const r = await w.h.dispatch("saveProduct", { name: "  Rocket   motor demonstrator ", category: "Rocket motor", description: "A 122 mm motor", specs: "Thrust 5 kN", energetic: true });
    expect(r).toEqual({ productId: "PRD-0001" });
    expect(w.db().products[0]).toMatchObject({ firmId: w.a.firmId, name: "Rocket motor demonstrator", category: "Rocket motor", description: "A 122 mm motor", specs: "Thrust 5 kN", energetic: true, archived: false });
    const second = await w.h.dispatch("saveProduct", { name: "Ground sensor", category: "Sensor", energetic: null });
    expect(second.productId).toBe("PRD-0002");
    expect(energeticWords(null)).toBe("Energetic: not stated");
    expect(energeticWords(true)).toBe("Energetic: yes");
    expect(energeticWords(false)).toBe("Energetic: no");

    w.h.setNow("2026-11-04T05:00:00.000Z");
    await w.h.dispatch("saveProduct", { id: r.productId, name: "Rocket motor demonstrator Mk2", category: "Rocket motor", energetic: false });
    expect(w.db().products[0]).toMatchObject({ name: "Rocket motor demonstrator Mk2", energetic: false, description: "", createdAt: "2026-11-03T05:00:00.000Z", updatedAt: "2026-11-04T05:00:00.000Z" });

    await w.h.dispatch("saveProduct", { id: second.productId, name: "Ground sensor", category: "Sensor", energetic: null, archived: true });
    expect(productRows(w.db(), w.viewer(w.a)).map((p) => [p.name, p.archived])).toEqual([["Rocket motor demonstrator Mk2", false], ["Ground sensor", true]]);
    const third = await w.h.dispatch("saveProduct", { name: "Ground sensor", category: "Sensor", energetic: null }); // the archived one does not block the name
    expect(third.productId).toBe("PRD-0003");
    await expect(w.h.dispatch("saveProduct", { id: second.productId, name: "Ground sensor", category: "Sensor", energetic: null, archived: false })).rejects.toMatchObject({ code: "conflict" });
    expect(w.db().audit.filter((e) => e.action === "product.saved")).toHaveLength(5);
    expect(validateDb(w.db(), DB_VALIDATOR_OPTS)).toEqual([]);
  });

  it("needs a name and a category; refuses a duplicate name, even in other letters; a different firm may use the same name", async () => {
    const w = await world();
    await expect(w.h.dispatch("saveProduct", { name: " ", category: "x", energetic: null })).rejects.toMatchObject({ code: "invalid", message: "Product name is required." });
    await expect(w.h.dispatch("saveProduct", { name: "x", category: " ", energetic: null })).rejects.toMatchObject({ code: "invalid", message: "Category is required." });
    await expect(w.h.dispatch("saveProduct", { name: "x".repeat(121), category: "c", energetic: null })).rejects.toMatchObject({ code: "invalid" });
    await expect(w.h.dispatch("saveProduct", { name: "x", category: "c", energetic: "yes" as unknown as boolean })).rejects.toMatchObject({ code: "invalid" });
    await w.h.dispatch("saveProduct", { name: "Fuze", category: "Fuze", energetic: true });
    await expect(w.h.dispatch("saveProduct", { name: "FUZE ", category: "Fuze", energetic: true })).rejects.toMatchObject({ code: "conflict" });
    w.asB();
    await expect(w.h.dispatch("saveProduct", { name: "Fuze", category: "Fuze", energetic: true })).resolves.toMatchObject({ productId: "PRD-0002" });
  });
});

describe("firm overview (M2-14)", () => {
  it("starts with nothing done, then ticks documents, product and application as they happen; registration evidence does not count as a document", async () => {
    const w = await world();
    let o = firmOverview(w.db(), w.viewer(w.a), TODAY)!;
    expect(o.steps.map((s) => [s.key, s.doneOn])).toEqual([["documents", null], ["product", null], ["facility", null]]);
    expect(o.steps[0].optional).toBe(true);
    expect(o.attention).toEqual([]);
    expect(o.waiting).toEqual([]);
    expect(o.applications).toEqual({ total: 0, byStatus: [] });

    await w.h.dispatch("addFirmDocument", { type: "iso9001", title: "ISO 9001", expiryDate: "2026-10-30", file: await fileInput("iso.pdf", "iso") });
    await w.h.dispatch("addFirmDocument", { type: "dpiit", title: "DPIIT", expiryDate: "2026-11-20", file: await fileInput("dpiit.pdf", "dpiit") });
    await w.h.dispatch("addFirmDocument", { type: "udyam", title: "Udyam", file: await fileInput("udyam.pdf", "udyam") });
    await w.h.dispatch("saveProduct", { name: "Fuze", category: "Fuze", energetic: true });
    o = firmOverview(w.db(), w.viewer(w.a), TODAY)!;
    expect(o.steps.map((s) => [s.key, !!s.doneOn])).toEqual([["documents", true], ["product", true], ["facility", false]]);
    expect(o.attention.map((r) => [r.title, r.status])).toEqual([["ISO 9001", "expired"], ["DPIIT", "expiring"]]);

    // an archived document is no longer a concern
    const iso = w.db().firmDocuments.find((d) => d.title === "ISO 9001")!;
    await w.h.dispatch("archiveFirmDocument", { id: iso.id });
    expect(firmOverview(w.db(), w.viewer(w.a), TODAY)!.attention.map((r) => r.title)).toEqual(["DPIIT"]);
  });

  it("is computed from this firm's data only", async () => {
    const w = await world();
    await w.h.dispatch("saveProduct", { name: "Fuze", category: "Fuze", energetic: true });
    const o = firmOverview(w.db(), w.viewer(w.b), TODAY)!;
    expect(o.steps.find((s) => s.key === "product")!.doneOn).toBeNull();
  });

  it("the audit log of a firm shows its own profile actions and not another firm's", async () => {
    const w = await world();
    await w.h.dispatch("saveProduct", { name: "Fuze", category: "Fuze", energetic: true });
    w.asB();
    await w.h.dispatch("saveProduct", { name: "Radar", category: "Radar", energetic: false });
    const seenByA = visibleAudit(w.db(), w.viewer(w.a)).filter((e) => e.action === "product.saved").map((e) => e.params.product);
    expect(seenByA).toEqual(["Fuze"]);
  });
});
