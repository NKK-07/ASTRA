// Application lists and entry points (docs/plan.md 6.1 "/applications", "/applications/new", "/applications/[id]"; M3-06). Pure.
// The firm sees its own applications. A facility's reviewers see an inbox of everything submitted to their facility, oldest
// first, and never a draft (tier 0, 4.2); what they know about the firm and product comes from the snapshots taken at submit.
import { acting, canSeeApplication } from "../access";
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { Application, Db, FacilityOrg, Id, ISODateTime } from "../types";
import { displayStatus, type DisplayStatus } from "./application";
import { facilityPage } from "./directory";
import { schemeLinkRows } from "./firm";

export type InboxSide = "firm" | "facility";

/** Every status chip, in reading order. "all" shows every application the viewer may see. */
export type InboxFilter = "all" | Exclude<DisplayStatus, "draft" | "withdrawn">;
export const INBOX_FILTERS: InboxFilter[] = ["all", "submitted", "under_review", "awaiting_firm", "approved", "rejected", "completed"];

/** How each status reads in the facility's chips. The same words as the status tag for a facility (6.3). */
export const INBOX_FILTER_LABELS: Record<InboxFilter, string> = {
  all: "All", submitted: "New", under_review: "Under review", awaiting_firm: "Waiting for firm",
  approved: "Approved", rejected: "Rejected", completed: "Completed"
};

/** Reads a query value as a filter; anything unknown is "all". */
export function parseInboxFilter(value: string | undefined): InboxFilter {
  return INBOX_FILTERS.find((f) => f === value) ?? "all";
}

export interface InboxRow {
  id: Id;
  href: string;
  /** The facility, for the firm's list; the firm, for the facility's inbox. */
  counterparty: string;
  productName: string;
  tests: string[];
  submittedAt: ISODateTime | null;
  status: DisplayStatus;
  /** Requests still waiting for the firm. */
  openRequests: number;
}

export interface InboxChip { filter: InboxFilter; label: string; count: number }

export interface InboxEmpty { title: string; body: string; action?: { label: string; href: string } }

export interface InboxView {
  side: InboxSide;
  /** Rows after the filter. */
  rows: InboxRow[];
  /** Facility inbox only: one chip per status, with how many applications have it. */
  chips: InboxChip[];
  /** Applications the viewer may see before the filter. */
  total: number;
  /** Set when `total` is 0, and when the filter hides everything. */
  empty: InboxEmpty | null;
}

const openRequestCount = (db: Db, applicationId: Id): number =>
  db.docRequests.filter((r) => r.applicationId === applicationId && r.status === "open").length;

function facilityEmpty(db: Db, facility: FacilityOrg): InboxEmpty {
  if (facility.verification.status !== "verified") {
    return { title: "No applications yet", body: "Your facility is awaiting verification; firms cannot apply until a platform admin verifies it." };
  }
  if (!db.facilityTests.some((t) => t.facilityId === facility.id && t.active)) {
    return { title: "No applications yet", body: "Add at least one test so firms can apply.", action: { label: "Add a test", href: "/facility/tests" } };
  }
  return { title: "No applications yet", body: "Firms can now find your facility. Make sure your checklist is published.", action: { label: "Open the checklist", href: "/facility/checklist" } };
}

/**
 * The list for `/applications`, or null when the viewer has no list (platform accounts, a role without review rights).
 * Firm: its own applications, drafts included, newest first. Facility: submitted and later, oldest submitted first.
 */
export function applicationInbox(db: Db, viewer: ActorRef | null | undefined, filter: InboxFilter = "all"): InboxView | null {
  const a = acting(db, viewer);
  if (!a) return null;

  if (a.org.kind === "firm") {
    const apps = db.applications.filter((x) => x.firmId === a.org.id && canSeeApplication(db, viewer, x))
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt) || y.id.localeCompare(x.id));
    const rows = apps.map((app): InboxRow => {
      const facility = db.orgs.find((o) => o.id === app.facilityId);
      return {
        id: app.id, href: `/applications/${app.id}`,
        counterparty: facility?.name ?? "",
        productName: app.productSnapshot?.name ?? db.products.find((p) => p.id === app.productId && p.firmId === app.firmId)?.name ?? "",
        tests: app.testSnapshot?.map((t) => t.name) ?? app.testIds.map((id) => db.facilityTests.find((t) => t.id === id)?.name).filter((n): n is string => !!n),
        submittedAt: app.submittedAt ?? null, status: displayStatus(db, app), openRequests: openRequestCount(db, app.id)
      };
    });
    return {
      side: "firm", rows, chips: [], total: rows.length,
      empty: rows.length === 0
        ? { title: "No applications yet", body: "Find a facility, pick your product and tests, and the facility's checklist appears.", action: { label: "Find a facility", href: "/facilities" } }
        : null
    };
  }

  if (a.org.kind !== "facility" || !can(db, viewer, "facility.review")) return null;
  const all = db.applications.filter((x) => x.facilityId === a.org.id && canSeeApplication(db, viewer, x))
    .sort((x, y) => (x.submittedAt ?? "").localeCompare(y.submittedAt ?? "") || x.id.localeCompare(y.id));
  const rowsAll = all.map((app): InboxRow => ({
    id: app.id, href: `/applications/${app.id}`,
    counterparty: app.firmSnapshot?.name ?? "",
    productName: app.productSnapshot?.name ?? "",
    tests: app.testSnapshot?.map((t) => t.name) ?? [],
    submittedAt: app.submittedAt ?? null, status: displayStatus(db, app), openRequests: openRequestCount(db, app.id)
  }));
  const chips: InboxChip[] = INBOX_FILTERS.map((f) => ({
    filter: f, label: INBOX_FILTER_LABELS[f], count: f === "all" ? rowsAll.length : rowsAll.filter((r) => r.status === f).length
  }));
  const rows = filter === "all" ? rowsAll : rowsAll.filter((r) => r.status === filter);
  let empty: InboxEmpty | null = null;
  if (rowsAll.length === 0) empty = facilityEmpty(db, a.org);
  else if (rows.length === 0) empty = { title: `Nothing is ${INBOX_FILTER_LABELS[filter].toLowerCase()}`, body: "No application has this status right now." };
  return { side: "facility", rows, chips, total: rowsAll.length, empty };
}

// ---------- /applications/new ----------

export interface NewApplicationChoices {
  facility: { id: Id; name: string };
  products: { id: Id; name: string; category: string; energetic: boolean | null }[];
  tests: { id: Id; name: string; family: string }[];
  /** Scheme links the firm holds; `productIds` empty means the link is not limited to some products. */
  schemes: { id: Id; label: string; funded: boolean; productIds: Id[] }[];
}

export type NewApplicationModel =
  /** No facility named in the address, or the viewer is not a firm that can apply. */
  | { status: "no_facility" }
  /** The facility is unknown, not verified, or has no active test. The page does not say which. */
  | { status: "unavailable" }
  | { status: "no_products"; facility: { id: Id; name: string } }
  | { status: "ok"; choices: NewApplicationChoices };

/** What the "Start an application" form offers for one facility (`facilityId` comes from the query string). */
export function newApplicationModel(db: Db, viewer: ActorRef | null | undefined, facilityId: Id | undefined): NewApplicationModel {
  if (!facilityId) return { status: "no_facility" };
  if (!can(db, viewer, "firm.apply")) return { status: "no_facility" };
  const page = facilityPage(db, viewer, facilityId);
  if (page.status !== "ok" || !page.canStartApplication) return { status: "unavailable" };
  const facility = { id: page.facility.id, name: page.facility.name };
  const products = db.products.filter((p) => p.firmId === viewer!.orgId && !p.archived)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((p) => ({ id: p.id, name: p.name, category: p.category, energetic: p.energetic }));
  if (products.length === 0) return { status: "no_products", facility };
  const schemes = schemeLinkRows(db, viewer).map((l) => ({
    id: l.id, label: `${l.schemeName}${l.reference ? `, sanction ${l.reference}` : ""}`,
    funded: l.funded, productIds: l.productIds
  }));
  return {
    status: "ok",
    choices: { facility, products, tests: page.facility.tests.map((t) => ({ id: t.id, name: t.name, family: t.family })), schemes }
  };
}

// ---------- /applications/[id] and /print ----------

export type ApplicationRoute =
  | { status: "not_found" }
  | { status: "no_access" }
  | { status: "ok"; side: InboxSide; application: Application };

/**
 * Who may open an application's page. An unknown id, and a draft seen from the facility's side (tier 0: it does not exist for
 * them), are "not found"; any other viewer who is neither a member of the firm nor reviewing staff of the facility gets
 * "no access".
 */
export function applicationRoute(db: Db, viewer: ActorRef | null | undefined, id: Id): ApplicationRoute {
  const app = db.applications.find((x) => x.id === id);
  if (!app) return { status: "not_found" };
  const a = acting(db, viewer);
  if (a && a.org.kind === "firm" && a.org.id === app.firmId) return { status: "ok", side: "firm", application: app };
  if (a && a.org.kind === "facility" && a.org.id === app.facilityId) {
    if (app.status === "draft") return { status: "not_found" };
    if (can(db, viewer, "facility.review") && canSeeApplication(db, viewer, app)) return { status: "ok", side: "facility", application: app };
  }
  return { status: "no_access" };
}
