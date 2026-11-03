// The empty database and the list of its collections. See docs/plan.md section 3 ("the database").
import type { Db, ISODateTime } from "./types";

/** Every array-valued collection of Db. validateDb checks each is an array; migrations must never drop one. */
export const COLLECTIONS = [
  "accounts", "orgs", "memberships", "checklistLayers", "facilityTests", "priorityRules", "firmDocuments",
  "schemeLinks", "products", "applications", "docRequests", "windows", "slotRequests", "records", "accessLog", "audit"
] as const satisfies readonly (keyof Db)[];

/** A brand-new database: nothing in it. The only generated value is the instance id. */
export function emptyDb(now: ISODateTime): Db {
  return {
    counters: {},
    accounts: [], orgs: [], memberships: [], checklistLayers: [], facilityTests: [], priorityRules: [],
    firmDocuments: [], schemeLinks: [], products: [], applications: [], docRequests: [], windows: [],
    slotRequests: [], records: [], accessLog: [], audit: [],
    meta: { createdAt: now, instanceId: globalThis.crypto.randomUUID() }
  };
}
