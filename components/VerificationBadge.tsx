"use client";
// How verification reads to people (docs/plan.md 5.3). VerificationBadge is the short form (tag, plus the verifier's
// sentence once verified); VerificationBanner is the full notice a firm or facility sees on its own overview.
import { formatDate } from "@/lib/client/format";
import { PENDING_FACILITY_BODY, PENDING_FIRM_BODY, PENDING_TITLE, verificationSummary, verifiedBadgeText } from "@/lib/domain/views/registration";
import type { Org } from "@/lib/domain/types";
import StatusTag from "./StatusTag";
import { Banner } from "./ui";

export default function VerificationBadge({ org, detail = true }: { org: Org; detail?: boolean }) {
  return (
    <span className="verification-badge">
      <StatusTag subject={{ kind: "verification", status: org.verification.status }} />
      {detail && org.verification.status === "verified" ? <span className="small muted"> {verifiedBadgeText(org, formatDate)}</span> : null}
    </span>
  );
}

/** Pending: what you can do meanwhile. Rejected: the reason exactly as written, and what to do next. Verified: the badge sentence. */
export function VerificationBanner({ org }: { org: Org }) {
  const s = verificationSummary(org);
  if (org.kind === "platform") return null;
  if (s.status === "pending") {
    return <Banner title={PENDING_TITLE} role="status">{org.kind === "firm" ? PENDING_FIRM_BODY : PENDING_FACILITY_BODY}</Banner>;
  }
  if (s.status === "rejected") {
    return (
      <Banner tone="danger" title="Registration rejected." role="status">
        A platform admin gave this reason: “{s.rejectionReason}”. Correct what it asks for and resubmit your registration with a short note on what changed.
      </Banner>
    );
  }
  return <Banner tone="ok" title="Verified." role="status">{verifiedBadgeText(org, formatDate).replace(/^Verified: /, "")}</Banner>;
}
