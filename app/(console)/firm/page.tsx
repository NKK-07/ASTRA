"use client";
// The firm's overview (docs/plan.md 6.1, M2-14): the verification notice, next steps, documents that are expiring or expired,
// what waits for the firm, and a summary of its applications. Sections with nothing in them are not listed.
import Link from "next/link";
import { useMemo } from "react";
import { RequireCap } from "@/components/Guard";
import NextSteps, { type NextStep } from "@/components/NextSteps";
import ResubmitForm from "@/components/ResubmitForm";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { VerificationBanner } from "@/components/VerificationBadge";
import { EmptyState, Head, Panel } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import { expiryWords, firmOverview, type FirmStep } from "@/lib/domain/views/firm";

const STEP_TEXT: Record<FirmStep["key"], { title: string; description: string; label: string; href: string }> = {
  documents: { title: "Add your documents", description: "Recognitions such as DPIIT, Udyam or ISO 9001, and your sanction letter. Optional: a new startup may have none, and each facility decides what it needs.", label: "Add documents", href: "/firm/documents" },
  product: { title: "Add a product", description: "The item you want to test. Facilities see only the product named in an application.", label: "Add a product", href: "/firm/products" },
  facility: { title: "Find a facility", description: "Pick a verified facility and its test, read its checklist, and start an application.", label: "Find a facility", href: "/facilities" }
};

const APPLICATION_LABEL: Record<string, string> = {
  draft: "Draft", submitted: "Submitted", under_review: "Under review", approved: "Approved", rejected: "Rejected", completed: "Completed", withdrawn: "Withdrawn"
};

function Overview() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const overview = useMemo(() => firmOverview(db, session, today), [db, session, today]);
  if (!overview) return null;
  const { firm, steps, attention, waiting, applications } = overview;

  const nextSteps: NextStep[] = steps.map((s) => {
    const t = STEP_TEXT[s.key];
    return { key: s.key, title: t.title, description: t.description, optional: s.optional, doneOn: s.doneOn, action: { label: t.label, href: t.href } };
  });

  return (
    <>
      <Head eyebrow="Firm" title={firm.name} />
      <VerificationBanner org={firm} />
      {firm.verification.status === "rejected" ? <ResubmitForm /> : null}

      {waiting.length > 0 ? (
        <Panel title="Waiting for you">
          <ul className="waiting-list" aria-label="Waiting for you">
            {waiting.map((w) => (
              <li key={w.key} className="li">
                <span className="count">{w.count}</span>
                <div className="x"><Link href={w.href}>{w.label}</Link></div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {attention.length > 0 ? (
        <Panel title="Documents expiring or expired" meta={<Link href="/firm/documents">Open documents</Link>}>
          <ul className="plain-rows" aria-label="Documents expiring or expired">
            {attention.map((d) => (
              <li key={d.id} className="li">
                <div className="x"><b>{d.title}</b> <span className="small muted">{d.typeLabel} · {d.expiryDate ? `expires ${formatDate(d.expiryDate)}` : ""}</span></div>
                <div>
                  <StatusTag subject={{ kind: "document", status: d.status, days: d.days !== null && d.days >= 0 ? d.days : undefined }} />
                  <span className="small muted"> {expiryWords(d)}</span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      <NextSteps steps={nextSteps} title="Next steps" />

      <Panel title="Applications">
        {applications.total === 0 ? (
          <EmptyState title="No applications yet">
            Find a facility to start one. <Link href="/facilities">Find a facility</Link>
          </EmptyState>
        ) : (
          <div className="pb">
            <ul className="plain-list" aria-label="Applications by status">
              {applications.byStatus.map((s) => <li key={s.status}>{APPLICATION_LABEL[s.status] ?? s.status}: {s.count}</li>)}
            </ul>
            <p><Link href="/applications">Open applications</Link></p>
          </div>
        )}
      </Panel>
    </>
  );
}

export default function FirmPage() {
  return (
    <Shell title="Overview">
      <RequireCap cap="firm.edit_profile">
        <Overview />
      </RequireCap>
    </Shell>
  );
}
