// A firm's own definitions (docs/plan.md 3, 5.3, 6.1; M2-13 and M2-14): its identity, the documents it keeps on its
// profile, its links to schemes, and its products. Every command acts for the firm the person is signed in to; none takes a
// firm id, and an id from another firm is reported as not found.
//
// The profile is never a gate: nothing here makes a blank field or a missing document stop the firm. Each facility decides
// what it asks for (checklists), and an application keeps a snapshot of exactly what was attached (M3).
import { isISODate } from "../../core/dates";
import { norm, tidy } from "../../core/norm";
import { FIRM_DOC_TYPES, FIRM_TYPES, SCHEMES, type SchemeId } from "../../core/reference";
import { appendAudit } from "../audit";
import { DomainError } from "../errors";
import { fileRefFromInput, type FileInput } from "../files";
import { nextId } from "../ids";
import { assertOwnFirmCap } from "../permissions";
import { actorStamp } from "../stamp";
import type { FirmDocType, FirmOrg, FirmType, Id, ISODate, Product, SchemeLink } from "../types";
import { assertEmail, assertName } from "./auth";
import { address, optionalText, text, type AddressInput } from "./registration";
import type { Command } from "./types";

// ---------- profile (M2-13) ----------

export const VERIFIED_IDENTITY_MESSAGE = "Changes to verified identity are not supported in this prototype";

export interface UpdateFirmProfileInput {
  name?: string;
  firmType?: FirmType;
  firmTypeOther?: string;
  address?: AddressInput;
  pan?: string;
  /** An empty text removes it. */
  cin?: string;
  gst?: string;
  signatory?: { name: string; designation: string; email?: string };
}

/**
 * The firm admin edits the identity a platform admin checks. Only while the registration is pending or rejected: once it is
 * verified the identity is read-only. Only the fields sent change. After a rejection the firm then resubmits
 * (resubmitRegistration) with a note on what changed.
 */
export const updateFirmProfile: Command<UpdateFirmProfileInput> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.edit_profile");
  if (firm.verification.status === "verified") throw new DomainError("not_allowed_in_state", VERIFIED_IDENTITY_MESSAGE);
  const i = (input ?? {}) as UpdateFirmProfileInput;

  const next: Partial<FirmOrg> = {};
  if (i.name !== undefined) next.name = assertName("Firm name", i.name);
  if (i.firmType !== undefined) {
    if (!FIRM_TYPES.some((t) => t.id === i.firmType)) throw new DomainError("invalid", "Choose the type of firm.");
    next.firmType = i.firmType;
  }
  const type = next.firmType ?? firm.firmType;
  if (i.firmType !== undefined || i.firmTypeOther !== undefined) {
    // the “other” text only means something when the type is “other”
    const other = type === "other" ? text("Firm type", i.firmTypeOther ?? firm.firmTypeOther, { max: 80 }) : undefined;
    next.firmTypeOther = other;
  }
  if (i.address !== undefined) next.address = address("Firm", i.address);
  if (i.pan !== undefined) next.pan = text("PAN", i.pan, { max: 20 }).toUpperCase(); // a PAN that does not look like one is hinted in the form, never refused
  if (i.signatory !== undefined) {
    const email = optionalText("Signatory email", i.signatory?.email, 200);
    if (email) assertEmail(email);
    next.signatory = {
      name: text("Signatory name", i.signatory?.name, { max: 120 }),
      designation: text("Signatory designation", i.signatory?.designation, { max: 80 }),
      ...(email ? { email: email.toLowerCase() } : {})
    };
  }

  const { firmTypeOther, ...plain } = next;
  Object.assign(firm, plain);
  if ("firmTypeOther" in next) { if (firmTypeOther) firm.firmTypeOther = firmTypeOther; else delete firm.firmTypeOther; }
  if (i.cin !== undefined) { const v = optionalText("CIN", i.cin, 30)?.toUpperCase(); if (v) firm.cin = v; else delete firm.cin; }
  if (i.gst !== undefined) { const v = optionalText("GST number", i.gst, 30)?.toUpperCase(); if (v) firm.gst = v; else delete firm.gst; }
  appendAudit(db, ctx, "firm.profile_updated", { kind: "org", id: firm.id }, { org: firm.name }, { firmId: firm.id });
};

// ---------- documents (M2-13) ----------

export const MAX_DOC_TITLE = 120;
export const EXPIRY_BEFORE_ISSUE_MESSAGE = "The expiry date is before the issue date.";

export interface AddFirmDocumentInput {
  type: FirmDocType;
  /** Defaults to the name of the document type. */
  title?: string;
  number?: string;
  issuer?: string;
  issueDate?: ISODate;
  expiryDate?: ISODate;
  file: FileInput;
  /** Drawings, specification sheets and safety data sheets may belong to one of the firm's products. */
  productId?: Id;
  /** Uploading this as a replacement archives that earlier document. */
  replacesDocId?: Id;
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function optionalDate(label: string, value: unknown): ISODate | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !isISODate(value)) throw new DomainError("invalid", `${label} must be a date like 2026-11-03.`);
  return value;
}

const firmProduct = (db: { products: Product[] }, firmId: Id, id: unknown): Product => {
  const p = db.products.find((x) => x.id === id && x.firmId === firmId);
  if (!p) throw new DomainError("not_found", "That product does not exist.");
  return p;
};

/**
 * Adds a document to the firm's profile. Nothing is required except the file and its type; the dates are optional because
 * many documents do not expire. A past expiry date is accepted and shows as “Expired”. With `replacesDocId` the earlier
 * document is archived in the same step (archived documents stay readable wherever they were already attached).
 */
export const addFirmDocument: Command<AddFirmDocumentInput, { documentId: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.edit_profile");
  const type = input?.type;
  if (typeof type !== "string" || !has(FIRM_DOC_TYPES, type)) throw new DomainError("invalid", "Choose what kind of document this is.");
  const title = optionalText("Title", input.title, MAX_DOC_TITLE) ?? FIRM_DOC_TYPES[type];
  const number = optionalText("Document number", input.number, 80);
  const issuer = optionalText("Issued by", input.issuer, 120);
  const issueDate = optionalDate("The issue date", input.issueDate);
  const expiryDate = optionalDate("The expiry date", input.expiryDate);
  if (issueDate && expiryDate && expiryDate < issueDate) throw new DomainError("invalid", EXPIRY_BEFORE_ISSUE_MESSAGE);
  const productId = input.productId ? firmProduct(db, firm.id, input.productId).id : undefined;

  let replaced = null as (typeof db.firmDocuments)[number] | null;
  if (input.replacesDocId !== undefined) {
    replaced = db.firmDocuments.find((d) => d.id === input.replacesDocId && d.firmId === firm.id) ?? null;
    if (!replaced) throw new DomainError("not_found", "The document to replace does not exist.");
    if (replaced.archived) throw new DomainError("not_allowed_in_state", "That document was already archived or replaced.");
  }

  const by = actorStamp(db, ctx.actor!);
  const file = fileRefFromInput(input.file, ctx.actor!.accountId, ctx.now);
  const id = nextId(db, "DOC");
  db.firmDocuments.push({
    id, firmId: firm.id, type: type as FirmDocType, title,
    ...(number ? { number } : {}), ...(issuer ? { issuer } : {}),
    ...(issueDate ? { issueDate } : {}), ...(expiryDate ? { expiryDate } : {}),
    file, ...(productId ? { productId } : {}), ...(replaced ? { replacesDocId: replaced.id } : {}),
    archived: false, createdAt: ctx.now, createdBy: by
  });
  appendAudit(db, ctx, "document.added", { kind: "document", id }, { document: title }, { firmId: firm.id });

  if (replaced) {
    replaced.archived = true;
    // Registration evidence of a firm that is not verified yet points at the new file, so the platform admin reads the current one.
    if (firm.verification.status !== "verified") firm.evidenceDocIds = firm.evidenceDocIds.map((d) => (d === replaced!.id ? id : d));
    appendAudit(db, ctx, "document.archived", { kind: "document", id: replaced.id }, { document: replaced.title }, { firmId: firm.id });
  }
  return { documentId: id };
};

/** Archives a document: it leaves the lists a firm picks from but stays readable where it is already attached. */
export const archiveFirmDocument: Command<{ id: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.edit_profile");
  const doc = db.firmDocuments.find((d) => d.id === input?.id && d.firmId === firm.id);
  if (!doc) throw new DomainError("not_found", "That document does not exist.");
  if (doc.archived) throw new DomainError("not_allowed_in_state", "This document is already archived.");
  doc.archived = true;
  appendAudit(db, ctx, "document.archived", { kind: "document", id: doc.id }, { document: doc.title }, { firmId: firm.id });
};

// ---------- scheme links (M2-13) ----------

export interface SaveSchemeLinkInput {
  /** Present when editing an existing link. */
  id?: Id;
  scheme: Exclude<SchemeId, "own">;
  /** The sanction number. */
  reference: string;
  endDate?: ISODate;
  sanctionDocId?: Id;
  productIds?: Id[];
}

/** Records that the firm works under a scheme (iDEX, TDF, Make and so on), with the sanction letter and the products it covers. */
export const saveSchemeLink: Command<SaveSchemeLinkInput, { schemeLinkId: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.edit_profile");
  const scheme = input?.scheme as string | undefined;
  if (typeof scheme !== "string" || scheme === "own" || !has(SCHEMES, scheme)) throw new DomainError("invalid", "Choose the scheme.");
  const reference = text("Sanction reference", input.reference, { max: 120 });
  const endDate = optionalDate("The end date", input.endDate);
  let sanctionDocId: Id | undefined;
  if (input.sanctionDocId) {
    const d = db.firmDocuments.find((x) => x.id === input.sanctionDocId && x.firmId === firm.id);
    if (!d) throw new DomainError("not_found", "The sanction letter does not exist.");
    sanctionDocId = d.id;
  }
  const productIds: Id[] = [];
  for (const p of Array.isArray(input.productIds) ? input.productIds : []) {
    const id = firmProduct(db, firm.id, p).id;
    if (!productIds.includes(id)) productIds.push(id);
  }

  const fields = { scheme: scheme as Exclude<SchemeId, "own">, reference, ...(endDate ? { endDate } : {}), ...(sanctionDocId ? { sanctionDocId } : {}), productIds };
  let link: SchemeLink | undefined;
  if (input.id !== undefined) {
    link = db.schemeLinks.find((l) => l.id === input.id && l.firmId === firm.id);
    if (!link) throw new DomainError("not_found", "That scheme link does not exist.");
    delete link.endDate; delete link.sanctionDocId; // optional fields are replaced, so a cleared one is really cleared
    Object.assign(link, fields);
  } else {
    link = { id: nextId(db, "SCH"), firmId: firm.id, ...fields, createdAt: ctx.now };
    db.schemeLinks.push(link);
  }
  appendAudit(db, ctx, "scheme_link.saved", { kind: "document", id: link.id }, { scheme: SCHEMES[scheme as SchemeId].name }, { firmId: firm.id });
  return { schemeLinkId: link.id };
};

// ---------- products (M2-14) ----------

export interface SaveProductInput {
  /** Present when editing an existing product. */
  id?: Id;
  name: string;
  category: string;
  description?: string;
  specs?: string;
  /** The default answer to “Does the item contain energetic material?”; null = not stated. */
  energetic: boolean | null;
  /** Archive (true) or bring back (false) an existing product. */
  archived?: boolean;
}

/** Adds a product, or changes one (give `id`). Facilities see only the product named in an application, never the firm's others. */
export const saveProduct: Command<SaveProductInput, { productId: Id }> = (db, ctx, input) => {
  const firm = assertOwnFirmCap(db, ctx.actor, "firm.edit_profile");
  const name = tidy(typeof input?.name === "string" ? input.name : "");
  if (!name) throw new DomainError("invalid", "Product name is required.");
  if (name.length > 120) throw new DomainError("invalid", "Product name can be at most 120 characters.");
  const category = tidy(typeof input.category === "string" ? input.category : "");
  if (!category) throw new DomainError("invalid", "Category is required.");
  if (category.length > 80) throw new DomainError("invalid", "Category can be at most 80 characters.");
  const description = text("Description", input.description, { max: 1000, required: false });
  const specs = text("Specifications", input.specs, { max: 2000, required: false });
  if (input.energetic !== null && typeof input.energetic !== "boolean") throw new DomainError("invalid", "Say whether the item contains energetic material, or leave it as not stated.");
  if (input.archived !== undefined && typeof input.archived !== "boolean") throw new DomainError("invalid", "Archived must be true or false.");

  const mine = db.products.filter((p) => p.firmId === firm.id);
  const existing = input.id !== undefined ? mine.find((p) => p.id === input.id) : undefined;
  if (input.id !== undefined && !existing) throw new DomainError("not_found", "That product does not exist.");
  const archived = input.archived ?? existing?.archived ?? false;
  const clash = archived ? undefined : mine.find((p) => !p.archived && p.id !== existing?.id && norm(p.name) === norm(name));
  if (clash) throw new DomainError("conflict", `A product named ‘${clash.name}’ already exists.`);

  let product: Product;
  if (existing) {
    Object.assign(existing, { name, category, description, specs, energetic: input.energetic, archived, updatedAt: ctx.now });
    product = existing;
  } else {
    product = { id: nextId(db, "PRD"), firmId: firm.id, name, category, description, specs, energetic: input.energetic, archived, createdAt: ctx.now, updatedAt: ctx.now };
    db.products.push(product);
  }
  appendAudit(db, ctx, "product.saved", { kind: "product", id: product.id }, { product: product.name }, { firmId: firm.id });
  return { productId: product.id };
};
