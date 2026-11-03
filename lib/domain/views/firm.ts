// What a firm's own pages show (docs/plan.md 6.1; M2-13 and M2-14). Pure. Every function reads only the firm the viewer is
// acting for, and only when the viewer's role may manage it (firm.edit_profile): another firm's documents and products
// are not reachable through any function here.
import { daysToExpiry, documentStatus, type DocStatus } from "../../core/docStatus";
import { FIRM_DOC_TYPES, FIRM_TYPES, SCHEMES } from "../../core/reference";
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { ApplicationStatus, Db, FileRef, FirmDocType, FirmOrg, Id, ISODate, ISODateTime } from "../types";
import type { WaitingItem } from "./facility";
import { missingSignoffs } from "./records";

/** The firm the viewer is acting for, when their role may manage it; otherwise null. */
export function viewerFirm(db: Db, viewer: ActorRef | null | undefined): FirmOrg | null {
  if (!viewer?.orgId || !can(db, viewer, "firm.edit_profile")) return null;
  return db.orgs.find((o): o is FirmOrg => o.kind === "firm" && o.id === viewer.orgId) ?? null;
}

export const firmTypeLabel = (firm: Pick<FirmOrg, "firmType" | "firmTypeOther">): string =>
  firm.firmType === "other" && firm.firmTypeOther ? firm.firmTypeOther : FIRM_TYPES.find((t) => t.id === firm.firmType)?.label ?? firm.firmType;

// ---------- profile ----------

export interface FirmProfileModel {
  firm: FirmOrg;
  /** Identity can be edited while the registration is pending or rejected. */
  editable: boolean;
  rejected: boolean;
}

export function firmProfile(db: Db, viewer: ActorRef | null | undefined): FirmProfileModel | null {
  const firm = viewerFirm(db, viewer);
  if (!firm) return null;
  return { firm, editable: firm.verification.status !== "verified", rejected: firm.verification.status === "rejected" };
}

// ---------- documents ----------

export interface DocumentRow {
  id: Id; type: FirmDocType; typeLabel: string; title: string;
  number: string | null; issuer: string | null;
  issueDate: ISODate | null; expiryDate: ISODate | null;
  status: DocStatus;
  /** Whole days to the expiry date (negative once expired); null without an expiry date. */
  days: number | null;
  file: FileRef;
  productId: Id | null; productName: string | null;
  /** Title of the document this one replaced. */
  replacesTitle: string | null;
  archived: boolean;
  /** Sent as registration evidence. */
  evidence: boolean;
  createdAt: ISODateTime;
}

/** The firm's documents: current ones first (oldest first), then archived ones. Nothing about any other firm. */
export function documentRows(db: Db, viewer: ActorRef | null | undefined, today: ISODate): DocumentRow[] {
  const firm = viewerFirm(db, viewer);
  if (!firm) return [];
  const rows = db.firmDocuments.filter((d) => d.firmId === firm.id).map((d): DocumentRow => ({
    id: d.id, type: d.type, typeLabel: FIRM_DOC_TYPES[d.type] ?? d.type, title: d.title,
    number: d.number ?? null, issuer: d.issuer ?? null, issueDate: d.issueDate ?? null, expiryDate: d.expiryDate ?? null,
    status: documentStatus(d, today), days: daysToExpiry(d, today), file: d.file,
    productId: d.productId ?? null, productName: d.productId ? db.products.find((p) => p.id === d.productId && p.firmId === firm.id)?.name ?? null : null,
    replacesTitle: d.replacesDocId ? db.firmDocuments.find((x) => x.id === d.replacesDocId && x.firmId === firm.id)?.title ?? null : null,
    archived: d.archived, evidence: firm.evidenceDocIds.includes(d.id), createdAt: d.createdAt
  }));
  return rows.sort((a, b) => Number(a.archived) - Number(b.archived) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

/** Documents that expire within 30 days or already have, newest problem first: soonest expiry first. */
export function documentsNeedingAttention(rows: DocumentRow[]): DocumentRow[] {
  return rows.filter((r) => !r.archived && (r.status === "expired" || r.status === "expiring")).sort((a, b) => (a.expiryDate ?? "").localeCompare(b.expiryDate ?? ""));
}

/** Words for a document's status next to its expiry date: “Expired 4 days ago”, “Expires today”, “Expires in 12 days”. */
export function expiryWords(row: Pick<DocumentRow, "status" | "days">): string {
  if (row.days === null) return "No expiry date";
  if (row.days < 0) return `Expired ${-row.days} ${row.days === -1 ? "day" : "days"} ago`;
  if (row.days === 0) return "Expires today";
  return `Expires in ${row.days} ${row.days === 1 ? "day" : "days"}`;
}

// ---------- scheme links ----------

export interface SchemeLinkRow {
  id: Id; scheme: string; schemeName: string; funded: boolean; reference: string; endDate: ISODate | null;
  sanctionDocId: Id | null; sanctionDocTitle: string | null;
  productIds: Id[]; productNames: string[];
}

export function schemeLinkRows(db: Db, viewer: ActorRef | null | undefined): SchemeLinkRow[] {
  const firm = viewerFirm(db, viewer);
  if (!firm) return [];
  return db.schemeLinks.filter((l) => l.firmId === firm.id).map((l): SchemeLinkRow => ({
    id: l.id, scheme: l.scheme, schemeName: SCHEMES[l.scheme]?.name ?? l.scheme, funded: SCHEMES[l.scheme]?.funded ?? false,
    reference: l.reference, endDate: l.endDate ?? null,
    sanctionDocId: l.sanctionDocId ?? null, sanctionDocTitle: l.sanctionDocId ? db.firmDocuments.find((d) => d.id === l.sanctionDocId && d.firmId === firm.id)?.title ?? null : null,
    productIds: l.productIds, productNames: l.productIds.map((id) => db.products.find((p) => p.id === id && p.firmId === firm.id)?.name).filter((n): n is string => !!n)
  }));
}

// ---------- products ----------

export interface ProductRow {
  id: Id; name: string; category: string; description: string; specs: string; energetic: boolean | null; archived: boolean;
  createdAt: ISODateTime; updatedAt: ISODateTime;
}

/** The firm's products: current ones first, then archived ones, each oldest first. */
export function productRows(db: Db, viewer: ActorRef | null | undefined): ProductRow[] {
  const firm = viewerFirm(db, viewer);
  if (!firm) return [];
  return db.products.filter((p) => p.firmId === firm.id)
    .map((p): ProductRow => ({ id: p.id, name: p.name, category: p.category, description: p.description, specs: p.specs, energetic: p.energetic, archived: p.archived, createdAt: p.createdAt, updatedAt: p.updatedAt }))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export const energeticWords = (e: boolean | null): string => (e === true ? "Energetic: yes" : e === false ? "Energetic: no" : "Energetic: not stated");

// ---------- overview ----------

export interface FirmStep { key: "documents" | "product" | "facility"; doneOn: ISODateTime | null; optional?: boolean }
export interface FirmOverview {
  firm: FirmOrg;
  steps: FirmStep[];
  /** Documents that have expired or expire within 30 days. */
  attention: DocumentRow[];
  /** Things waiting for the firm. A section with nothing in it is not listed. */
  waiting: WaitingItem[];
  applications: { total: number; byStatus: { status: ApplicationStatus; count: number }[] };
}

const earliest = (times: string[]): ISODateTime | null => [...times].sort()[0] ?? null;

export function firmOverview(db: Db, viewer: ActorRef | null | undefined, today: ISODate): FirmOverview | null {
  const firm = viewerFirm(db, viewer);
  if (!firm) return null;
  const apps = db.applications.filter((a) => a.firmId === firm.id);
  const open = db.docRequests.filter((r) => r.firmId === firm.id && r.status === "open").length;
  const toSign = db.records.filter((r) => r.firmId === firm.id && !r.seal && r.result && missingSignoffs(r).includes("firm_representative")).length;
  const byStatus = (["draft", "submitted", "under_review", "approved", "rejected", "completed", "withdrawn"] as ApplicationStatus[])
    .map((status) => ({ status, count: apps.filter((a) => a.status === status).length })).filter((x) => x.count > 0);
  return {
    firm,
    steps: [
      { key: "documents", optional: true, doneOn: earliest(db.firmDocuments.filter((d) => d.firmId === firm.id && !firm.evidenceDocIds.includes(d.id)).map((d) => d.createdAt)) },
      { key: "product", doneOn: earliest(db.products.filter((p) => p.firmId === firm.id).map((p) => p.createdAt)) },
      { key: "facility", doneOn: earliest(apps.map((a) => a.createdAt)) }
    ],
    attention: documentsNeedingAttention(documentRows(db, viewer, today)),
    waiting: [
      ...(open > 0 ? [{ key: "open-requests", label: "Requests from facilities to answer", count: open, href: "/applications" }] : []),
      ...(toSign > 0 ? [{ key: "records-to-sign", label: "Trial records waiting for your signature", count: toSign, href: "/records" }] : [])
    ],
    applications: { total: apps.length, byStatus }
  };
}
