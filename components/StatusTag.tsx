"use client";
// One status vocabulary per viewer (docs/plan.md 6.3). The label always says the status; the tone only adds emphasis.
import { Tag, type Tone } from "./ui";

export type Viewer = "firm" | "facility";

export type StatusSubject =
  | { kind: "application"; status: "draft" | "submitted" | "under_review" | "approved" | "rejected" | "completed" | "withdrawn"; awaitingFirm?: boolean }
  | { kind: "request"; status: "open" | "supplied" | "waived" | "withdrawn" }
  | { kind: "window"; status: "draft" | "open" | "closed" | "proposed" | "published" }
  | { kind: "verification"; status: "pending" | "verified" | "rejected" }
  | { kind: "grant"; status: "active" | "pending_confirmation" | "refused" | "revoked" }
  | { kind: "document"; status: "valid" | "expiring" | "expired" | "no_expiry"; days?: number }
  | { kind: "record"; status: "open" | "ready" | "sealed" };

export interface StatusInfo { label: string; tone: Tone }

/** Label and tone for a thing as seen by the firm or by the facility. */
export function statusInfo(subject: StatusSubject, viewer: Viewer = "firm"): StatusInfo {
  const facility = viewer === "facility";
  switch (subject.kind) {
    case "application": {
      if ((subject.status === "submitted" || subject.status === "under_review") && subject.awaitingFirm) {
        return facility ? { label: "Waiting for firm", tone: "s" } : { label: "Action needed", tone: "a" };
      }
      switch (subject.status) {
        case "draft": return { label: "Draft", tone: "s" };
        case "submitted": return facility ? { label: "New", tone: "a" } : { label: "Submitted", tone: "i" };
        case "under_review": return { label: "Under review", tone: "i" };
        case "approved": return { label: "Approved", tone: "ok" };
        case "rejected": return { label: "Rejected", tone: "r" };
        case "completed": return { label: "Completed", tone: "ok" };
        case "withdrawn": return { label: "Withdrawn", tone: "s" };
      }
      break;
    }
    case "request":
      switch (subject.status) {
        case "open": return facility ? { label: "Waiting for firm", tone: "s" } : { label: "Action needed", tone: "a" };
        case "supplied": return facility ? { label: "Check reply", tone: "a" } : { label: "Sent", tone: "i" };
        case "waived": return { label: "Skipped", tone: "s" };
        case "withdrawn": return { label: "Withdrawn", tone: "s" };
      }
      break;
    case "window":
      switch (subject.status) {
        case "draft": return { label: "Draft", tone: "s" };
        case "open": return { label: "Open for requests", tone: "i" };
        case "closed": return { label: "Closed", tone: "s" };
        case "proposed": return { label: "Allocation proposed", tone: "a" };
        case "published": return { label: "Published", tone: "ok" };
      }
      break;
    case "verification":
      switch (subject.status) {
        case "pending": return { label: "Awaiting verification", tone: "i" };
        case "verified": return { label: "Verified", tone: "ok" };
        case "rejected": return { label: "Rejected", tone: "r" };
      }
      break;
    case "grant":
      switch (subject.status) {
        case "active": return { label: "Active", tone: "ok" };
        case "pending_confirmation": return { label: "Waiting for admin confirmation", tone: "a" };
        case "refused": return { label: "Refused", tone: "r" };
        case "revoked": return { label: "Removed", tone: "s" };
      }
      break;
    case "document":
      switch (subject.status) {
        case "valid": return { label: "Valid", tone: "ok" };
        case "expiring": return { label: subject.days !== undefined ? `Expires in ${subject.days} ${subject.days === 1 ? "day" : "days"}` : "Expiring", tone: "a" };
        case "expired": return { label: "Expired", tone: "r" };
        case "no_expiry": return { label: "No expiry date", tone: "s" };
      }
      break;
    case "record":
      switch (subject.status) {
        case "open": return { label: "Open", tone: "s" };
        case "ready": return { label: "Ready to seal", tone: "a" };
        case "sealed": return { label: "Sealed", tone: "ok" };
      }
      break;
  }
  return { label: "Unknown", tone: "s" };
}

export default function StatusTag({ subject, viewer = "firm" }: { subject: StatusSubject; viewer?: Viewer }) {
  const { label, tone } = statusInfo(subject, viewer);
  return <Tag tone={tone}>{label}</Tag>;
}
