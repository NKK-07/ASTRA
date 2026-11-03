// Who may see which names (docs/plan.md 4.4). Pure. The interface applies these rules; the prototype's honesty note says
// so in every console footer. A firm's real name is shown to its own members, to platform admin and MoD oversight, and
// to the active members of the facility the firm is dealing with. Everyone else sees "Firm n" inside a window and
// "Another firm" anywhere else.
import { activeRoles, can } from "./permissions";
import type { ActorRef } from "./stamp";
import type { Db, Id } from "./types";

/**
 * The global pseudonym of each firm in a window: every firm with a slot request is numbered 1, 2, 3 ... by its first
 * request (createdAt, then id). The same for every viewer, so two firms comparing screens agree on who "Firm 3" is.
 */
export function firmPseudonyms(db: Db, windowId: Id): Map<Id, number> {
  const first = new Map<Id, { at: string; id: Id }>();
  for (const r of db.slotRequests) {
    if (r.windowId !== windowId) continue;
    const seen = first.get(r.firmId);
    if (!seen || r.createdAt < seen.at || (r.createdAt === seen.at && r.id < seen.id)) first.set(r.firmId, { at: r.createdAt, id: r.id });
  }
  const order = [...first].sort(([, a], [, b]) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return new Map(order.map(([firmId], i) => [firmId, i + 1]));
}

/** Platform admin, MoD oversight, or an active member of this facility: the people who see firm names in a window's queue. */
export function mayNameFirmsAt(db: Db, viewer: ActorRef | null | undefined, facilityId: Id): boolean {
  if (!viewer?.orgId) return false;
  const org = db.orgs.find((o) => o.id === viewer.orgId);
  if (!org || !db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === org.id)) return false;
  if (org.kind === "platform") return can(db, viewer, "oversight.view");
  return org.kind === "facility" && org.id === facilityId && activeRoles(db, viewer.accountId, org.id).length > 0;
}

/** Whether the viewer acts for this firm (and holds a role there). */
export function isOwnFirm(db: Db, viewer: ActorRef | null | undefined, firmId: Id): boolean {
  if (!viewer?.orgId || viewer.orgId !== firmId) return false;
  return db.memberships.some((m) => m.accountId === viewer.accountId && m.orgId === firmId) && activeRoles(db, viewer.accountId, firmId).length > 0;
}

/**
 * The name to print for an organisation. Facilities are public. A firm's name needs the right to see it: its own member,
 * platform, oversight, or staff of `facilityId` (the facility the context is about). Otherwise "Firm n" when a window is
 * given and the firm has a request in it, else "Another firm".
 */
export function displayName(
  db: Db, viewer: ActorRef | null | undefined, kind: "firm" | "facility", id: Id, context: { windowId?: Id; facilityId?: Id } = {}
): string {
  const org = db.orgs.find((o) => o.id === id && o.kind === kind);
  if (!org) return kind === "firm" ? "Another firm" : "";
  if (kind === "facility") return org.name;
  const win = context.windowId ? db.windows.find((w) => w.id === context.windowId) : undefined;
  const facilityId = context.facilityId ?? win?.facilityId;
  if (isOwnFirm(db, viewer, id) || (facilityId && mayNameFirmsAt(db, viewer, facilityId)) || (viewer?.orgId && db.orgs.find((o) => o.id === viewer.orgId)?.kind === "platform" && can(db, viewer, "oversight.view"))) {
    return org.name;
  }
  const n = context.windowId ? firmPseudonyms(db, context.windowId).get(id) : undefined;
  return n ? `Firm ${n}` : "Another firm";
}
