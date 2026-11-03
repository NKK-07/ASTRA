// How a firm's or facility's verification reads to the people it concerns (docs/plan.md 5.3, 5.4). Pure.
import type { Org, VerificationEvent, VerificationStatus } from "../types";

export interface VerificationSummary {
  status: VerificationStatus;
  /** The latest event that decided the status: the verification, the rejection, or the registration / resubmission still waiting. */
  event: VerificationEvent | null;
  /** Rejection reason, exactly as the admin wrote it; null unless the status is "rejected". */
  rejectionReason: string | null;
}

/** The newest history event of a given kind, or null. */
export function lastEvent(org: Org, kind: VerificationEvent["kind"]): VerificationEvent | null {
  for (let i = org.verification.history.length - 1; i >= 0; i--) if (org.verification.history[i].kind === kind) return org.verification.history[i];
  return null;
}

export function verificationSummary(org: Org): VerificationSummary {
  const { status } = org.verification;
  if (status === "verified") return { status, event: lastEvent(org, "verified") ?? lastEvent(org, "bootstrapped"), rejectionReason: null };
  if (status === "rejected") {
    const e = lastEvent(org, "rejected");
    return { status, event: e, rejectionReason: e?.note ?? null };
  }
  return { status, event: lastEvent(org, "resubmitted") ?? lastEvent(org, "registered"), rejectionReason: null };
}

/** Exactly as the plan words the badge (5.3): who checked, when, and the note. */
export function verifiedBadgeText(org: Org, formatDate: (iso: string) => string): string {
  const e = verificationSummary(org).event;
  if (!e) return "Verified: no details recorded.";
  return `Verified: documents checked by ${e.by.name} on ${formatDate(e.at)}; no registry lookup. Note: ${e.note}`;
}

/** What a pending firm sees on its overview (plan 5.3): a bold first sentence, then what it can do meanwhile. */
export const PENDING_TITLE = "Awaiting verification by a platform admin.";
export const PENDING_FIRM_BODY = "You can build your profile and prepare drafts; you cannot submit applications yet.";
export const PENDING_FACILITY_BODY = "You can define your profile, tests and checklist and add staff. Firms cannot find or apply to your facility until it is verified.";
export const PENDING_FIRM_TEXT = `${PENDING_TITLE} ${PENDING_FIRM_BODY}`;
export const PENDING_FACILITY_TEXT = `${PENDING_TITLE} ${PENDING_FACILITY_BODY}`;

/** A PAN is 5 letters, 4 digits, 1 letter. Used only to show a hint: it never blocks a registration. */
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const PAN_HINT = "This does not look like a PAN (5 letters, 4 digits, 1 letter). You can still continue.";
export const looksLikePan = (pan: string): boolean => PAN_PATTERN.test(pan.trim().toUpperCase());

/** Wording for the facility kind help (plan 5.3). */
export const FACILITY_KIND_HELP = "Proof range: you can open the reserved three-day quarterly window and appoint a range authority. Labs and other ranges agree trial dates directly with approved firms.";
