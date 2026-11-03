// The platform admin overview (docs/plan.md 6.1 row "/admin", M1-15) and the people list. Pure.
import { daysBetween, istDate } from "../../core/dates";
import { FACILITY_KINDS, FIRM_DOC_TYPES, FIRM_TYPES, OWNING_BODIES } from "../../core/reference";
import { roleLabel } from "../roles";
import type { ActorRef } from "../stamp";
import type { Db, FacilityOrg, FileRef, FirmOrg, Id, ISODateTime, Org, RoleKey, VerificationEvent, VerificationStatus } from "../types";
import { lastEvent } from "./registration";

export interface AdminStepState { key: "second_admin" | "oversight" | "platform_lines" | "backup"; doneOn: ISODateTime | null }

export interface AdminOverview {
  steps: AdminStepState[];
  pendingVerifications: number;
  appointmentsWaiting: number;
  lastBackupAt: ISODateTime | null;
}

function firstGrantAt(db: Db, role: RoleKey, skip = 0): ISODateTime | null {
  const times: ISODateTime[] = [];
  for (const m of db.memberships) for (const g of m.grants) if (g.role === role && g.status === "active") times.push(g.grantedAt);
  times.sort();
  return times[skip] ?? null;
}

export function adminOverview(db: Db): AdminOverview {
  const platformLayer = db.checklistLayers.find((l) => l.kind === "platform");
  const published = platformLayer?.versions[0]?.publishedAt ?? null;
  let appointments = 0;
  for (const m of db.memberships) for (const g of m.grants) if (g.status === "pending_confirmation") appointments++;
  return {
    steps: [
      { key: "second_admin", doneOn: firstGrantAt(db, "platform_admin", 1) },
      { key: "oversight", doneOn: firstGrantAt(db, "mod_oversight") },
      { key: "platform_lines", doneOn: published },
      { key: "backup", doneOn: db.meta.lastBackupAt ?? null }
    ],
    pendingVerifications: db.orgs.filter((o) => o.kind !== "platform" && o.verification.status === "pending").length,
    appointmentsWaiting: appointments,
    lastBackupAt: db.meta.lastBackupAt ?? null
  };
}

export interface PlatformPerson {
  accountId: Id;
  name: string;
  email: string;
  roleKeys: RoleKey[];
  mustChangePasscode: boolean;
  createdAt: ISODateTime;
  /** Name of the account that created this one, or null for the first admin. */
  createdByName: string | null;
}

/** Everyone who belongs to the platform organisation, oldest first. */
export function platformPeople(db: Db, platformOrgId: Id): PlatformPerson[] {
  const out: PlatformPerson[] = [];
  for (const m of db.memberships) {
    if (m.orgId !== platformOrgId) continue;
    const a = db.accounts.find((x) => x.id === m.accountId);
    if (!a) continue;
    const creator = a.createdBy ? db.accounts.find((x) => x.id === a.createdBy) : undefined;
    out.push({
      accountId: a.id, name: a.name, email: a.email,
      roleKeys: m.grants.filter((g) => g.status === "active").map((g) => g.role),
      mustChangePasscode: a.mustChangePasscode, createdAt: a.createdAt, createdByName: creator?.name ?? null
    });
  }
  return out;
}

export interface SealKeyNotice { tone: "ok" | "warn"; title: string; text: string }

/**
 * Reads the answer of GET /api/v1/key. A development key (public secret) or sealing switched off is a warning;
 * anything unreadable is also a warning, never silence.
 */
export function sealKeyNotice(res: unknown): SealKeyNotice {
  const r = res as { sealingEnabled?: unknown; keys?: unknown } | null;
  if (!r || typeof r !== "object" || !Array.isArray(r.keys)) {
    return { tone: "warn", title: "Sealing key unknown", text: "The server did not say which key it seals with." };
  }
  const keys = r.keys as { dev?: unknown; revoked?: unknown }[];
  const dev = keys.some((k) => k && k.dev === true && k.revoked !== true);
  if (r.sealingEnabled !== true) {
    return { tone: "warn", title: "Sealing is off", text: "The server has only the development key. Set SEAL_SECRET (at least 32 characters) to turn sealing on." };
  }
  if (dev) return { tone: "warn", title: "Development key", text: "Set SEAL_SECRET. Seals made with the development key can be forged by anyone." };
  return { tone: "ok", title: "Sealing key set", text: "The server seals with its own key." };
}

// ---------- verifications (docs/plan.md 5.3, 5.4, M2-04) ----------

export interface VerificationListItem {
  orgId: Id; name: string; kind: "firm" | "facility"; status: VerificationStatus;
  /** When the registration (or the latest resubmission) arrived. */
  since: ISODateTime;
  waitingDays: number;
  registrant: string;
}

const registrantName = (db: Db, org: Org): string => db.accounts.find((a) => a.id === org.createdBy)?.name ?? "Unknown";

function listItem(db: Db, org: FirmOrg | FacilityOrg, today: string): VerificationListItem {
  const since = (lastEvent(org, "resubmitted") ?? lastEvent(org, "registered"))?.at ?? org.createdAt;
  return {
    orgId: org.id, name: org.name, kind: org.kind, status: org.verification.status, since,
    waitingDays: Math.max(0, daysBetween(istDate(since), today)), registrant: registrantName(db, org)
  };
}

function decidedAt(org: Org): ISODateTime {
  const h = org.verification.history;
  return h.length ? h[h.length - 1].at : "";
}

/** Pending registrations, oldest first, and the ones already decided, newest decision first. `today` is an India calendar date. */
export function verificationList(db: Db, today: string): { pending: VerificationListItem[]; decided: VerificationListItem[] } {
  const orgs = db.orgs.filter((o): o is FirmOrg | FacilityOrg => o.kind !== "platform");
  const pending = orgs.filter((o) => o.verification.status === "pending").map((o) => listItem(db, o, today)).sort((a, b) => a.since.localeCompare(b.since));
  const decided = orgs.filter((o) => o.verification.status !== "pending")
    .sort((a, b) => decidedAt(b).localeCompare(decidedAt(a)))
    .map((o) => listItem(db, o, today));
  return { pending, decided };
}

export interface EvidenceItem {
  /** Registration evidence (a firm document) or the facility's authorising letter. */
  kind: "registration_evidence" | "authorising_letter";
  docId: Id | null;
  title: string; typeLabel: string;
  file: Pick<FileRef, "sha256" | "name" | "size" | "mime">;
}
export interface HistoryRow { kind: string; label: string; note: string; by: string; byOrg: string; at: ISODateTime }
export interface VerificationDetail {
  orgId: Id; name: string; kind: "firm" | "facility"; status: VerificationStatus;
  registrant: string;
  identity: { label: string; value: string }[];
  evidence: EvidenceItem[];
  history: HistoryRow[];
  /** False with a reason when this admin has a membership in the organisation (guard 3.8) or it is not pending. */
  canDecide: boolean;
  cannotDecideReason: string | null;
}

const EVENT_LABEL: Record<VerificationEvent["kind"], string> = {
  registered: "Registered", verified: "Verified", rejected: "Rejected", resubmitted: "Resubmitted", bootstrapped: "Set up"
};

function addressLine(a: { line1: string; line2?: string; city: string; state: string; pin: string }): string {
  return [a.line1, a.line2, `${a.city}, ${a.state} ${a.pin}`].filter(Boolean).join(", ");
}

export function verificationDetail(db: Db, orgId: Id, viewer: ActorRef | null | undefined): VerificationDetail | null {
  const org = db.orgs.find((o): o is FirmOrg | FacilityOrg => o.id === orgId && o.kind !== "platform");
  if (!org) return null;
  const identity: { label: string; value: string }[] = [];
  const evidence: EvidenceItem[] = [];
  if (org.kind === "firm") {
    const typeLabel = FIRM_TYPES.find((t) => t.id === org.firmType)?.label ?? org.firmType;
    identity.push(
      { label: "Legal name", value: org.name },
      { label: "Type", value: org.firmType === "other" && org.firmTypeOther ? `Other: ${org.firmTypeOther}` : typeLabel },
      { label: "Address", value: addressLine(org.address) },
      { label: "PAN", value: org.pan },
      { label: "CIN", value: org.cin ?? "Not given" },
      { label: "GST", value: org.gst ?? "Not given" },
      { label: "Signatory", value: `${org.signatory.name}, ${org.signatory.designation}${org.signatory.email ? `, ${org.signatory.email}` : ""}` }
    );
    for (const id of org.evidenceDocIds) {
      const d = db.firmDocuments.find((x) => x.id === id && x.firmId === org.id);
      if (d) evidence.push({ kind: "registration_evidence", docId: d.id, title: d.title, typeLabel: FIRM_DOC_TYPES[d.type] ?? d.type, file: d.file });
    }
  } else {
    const body = org.owningBody === "Other" && org.owningBodyOther ? org.owningBodyOther : OWNING_BODIES.find((b) => b.id === org.owningBody)?.label ?? org.owningBody;
    identity.push(
      { label: "Name", value: org.name },
      { label: "Owning body", value: body },
      { label: "Kind", value: FACILITY_KINDS.find((k) => k.id === org.facilityKind)?.label ?? org.facilityKind },
      { label: "Location", value: addressLine(org.location) },
      { label: "Nodal officer", value: `${org.nodalOfficer.name}, ${org.nodalOfficer.designation}, ${org.nodalOfficer.email}${org.nodalOfficer.phone ? `, ${org.nodalOfficer.phone}` : ""}` },
      ...(org.description ? [{ label: "Description", value: org.description }] : [])
    );
    evidence.push({ kind: "authorising_letter", docId: null, title: "Authorising letter", typeLabel: "Authorising letter", file: org.authorisingLetter });
  }

  const member = !!viewer && db.memberships.some((m) => m.orgId === org.id && m.accountId === viewer.accountId);
  let cannotDecideReason: string | null = null;
  if (org.verification.status !== "pending") {
    cannotDecideReason = org.verification.status === "verified" ? "This organisation is already verified." : "This registration was rejected. It can be decided again after it is resubmitted.";
  } else if (member) {
    cannotDecideReason = "You are a member of this organisation, so another admin must verify it.";
  }
  return {
    orgId: org.id, name: org.name, kind: org.kind, status: org.verification.status, registrant: registrantName(db, org),
    identity, evidence,
    history: org.verification.history.map((e) => ({ kind: e.kind, label: EVENT_LABEL[e.kind], note: e.note, by: e.by.name, byOrg: e.by.orgName, at: e.at })),
    canDecide: cannotDecideReason === null, cannotDecideReason
  };
}

export interface AppointmentItem {
  membershipId: Id; role: string; roleLabel: string;
  accountName: string; facilityId: Id; facilityName: string;
  grantedBy: string; grantedAt: ISODateTime;
  /** Why Confirm is not possible right now (facility not verified, not a proof range, admin is a member). Refuse stays possible. */
  cannotConfirmReason: string | null;
}

/** Roles waiting for a platform admin (the range authority), oldest first. */
export function pendingAppointments(db: Db, viewer: ActorRef | null | undefined): AppointmentItem[] {
  const out: AppointmentItem[] = [];
  for (const m of db.memberships) {
    const facility = db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === m.orgId);
    if (!facility) continue;
    for (const g of m.grants) {
      if (g.status !== "pending_confirmation") continue;
      const account = db.accounts.find((a) => a.id === m.accountId);
      let reason: string | null = null;
      if (viewer && m.accountId === viewer.accountId) reason = "You cannot decide your own appointment.";
      else if (viewer && db.memberships.some((x) => x.orgId === facility.id && x.accountId === viewer.accountId)) reason = "You are a member of this facility, so another admin must confirm this appointment.";
      else if (facility.verification.status !== "verified") reason = "Verify the facility first.";
      else if (facility.facilityKind !== "proof_range") reason = "A range authority is appointed only at a proof range.";
      out.push({
        membershipId: m.id, role: g.role, roleLabel: roleLabel(g.role, facility.customRoles), accountName: account?.name ?? "Unknown",
        facilityId: facility.id, facilityName: facility.name, grantedBy: g.grantedBy.name, grantedAt: g.grantedAt, cannotConfirmReason: reason
      });
    }
  }
  return out.sort((a, b) => a.grantedAt.localeCompare(b.grantedAt));
}
