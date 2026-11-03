// Who may open which stored file (docs/plan.md 4.2 and 4.3). Pure. M2-02 holds the registration-evidence rule; the
// visibility tiers for applications, requests and trial records arrive with M3 (canOpenLineFiles and the others).
import { can } from "./permissions";
import { activeRoles, type ActorRef } from "./stamp";
import type { Account, Db, FirmOrg, Id, Org } from "./types";

/** The signed-in account, the organisation it acts for, and at least one active role there. Null for anything else. */
export function acting(db: Db, viewer: ActorRef | null | undefined): { account: Account; org: Org } | null {
  if (!viewer || !viewer.orgId) return null;
  const account = db.accounts.find((a) => a.id === viewer.accountId);
  const org = db.orgs.find((o) => o.id === viewer.orgId);
  if (!account || account.disabled || account.mustChangePasscode || !org) return null;
  if (activeRoles(db, account.id, org.id).length === 0) return null;
  return { account, org };
}

export type EvidenceViewer = "platform_admin" | "firm_member";

/**
 * Who opens a firm's registration evidence: a platform admin (logged in the firm's access log) or a member of the firm
 * itself (not logged). Returns which of the two the viewer is, or null when the viewer may not open it.
 */
export function registrationEvidenceViewer(db: Db, viewer: ActorRef | null | undefined, firmId: Id): EvidenceViewer | null {
  const a = acting(db, viewer);
  if (!a) return null;
  if (a.org.kind === "firm" && a.org.id === firmId) return "firm_member";
  if (a.org.kind === "platform" && can(db, viewer, "platform.verify_orgs")) return "platform_admin";
  return null;
}

export const canOpenRegistrationEvidence = (db: Db, viewer: ActorRef | null | undefined, firmId: Id): boolean =>
  registrationEvidenceViewer(db, viewer, firmId) !== null;

/** The registration evidence files of a firm, through the ids stored on the firm. */
export function registrationEvidenceDocs(db: Db, firm: FirmOrg) {
  return firm.evidenceDocIds.map((id) => db.firmDocuments.find((d) => d.id === id && d.firmId === firm.id)).filter((d) => !!d);
}
