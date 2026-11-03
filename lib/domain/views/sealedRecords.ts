// Sealed trial records the signed-in person may see, for the list on /verify (docs/plan.md 6.1, M4-10).
// Pure. Visible: members of the record's firm, active members of the record's facility, and holders of "oversight.view"
// (platform admin and MoD oversight, who see records in aggregate on /ministry). Anyone else, and nobody signed out, sees none.
import { acting } from "../access";
import { can } from "../permissions";
import type { ActorRef } from "../stamp";
import type { Db, Id, Outcome } from "../types";

export interface SealedRecordRow {
  id: Id;
  /** "REC-0001 · 3f9a2c1b": the id with the first 8 characters of the instance. */
  label: string;
  firm: string;
  facility: string;
  product: string;
  test: string;
  date: string;
  outcome: Outcome | null;
  sealedAt: string;
  keyId: string;
}

export function visibleSealedRecords(db: Db, viewer: ActorRef | null | undefined): SealedRecordRow[] {
  const a = acting(db, viewer);
  if (!a || !viewer) return [];
  const oversight = a.org.kind === "platform" && can(db, viewer, "oversight.view");
  const rows: SealedRecordRow[] = [];
  for (const r of db.records) {
    if (!r.seal) continue;
    const mine = (a.org.kind === "firm" && a.org.id === r.firmId) || (a.org.kind === "facility" && a.org.id === r.facilityId);
    if (!mine && !oversight) continue;
    rows.push({
      id: r.id, label: `${r.id} · ${db.meta.instanceId.slice(0, 8)}`,
      firm: r.names.firm, facility: r.names.facility, product: r.names.product, test: r.names.test,
      date: r.date, outcome: r.result?.outcome ?? null, sealedAt: r.seal.signedAt, keyId: r.seal.keyId
    });
  }
  return rows.sort((x, y) => (x.sealedAt < y.sealedAt ? 1 : x.sealedAt > y.sealedAt ? -1 : 0));
}
