"use client";
// The facility's workspace for one application (docs/plan.md 6.5 "Staff application workspace", M3-09 and M3-10).
// Reading order is fixed: header, "Needs your attention", requests with the "Ask for a document" form, the checklist by
// stage; and in the right column the decision, the firm's snapshot and the activity. Everything comes from
// staffApplicationView, which only answers for staff of the facility the application was sent to.
import { useMemo, useState } from "react";
import { formatDate } from "@/lib/client/format";
import { istDate } from "@/lib/core/dates";
import { useApp } from "@/lib/client/store";
import { staffApplicationView } from "@/lib/domain/views/staffApplication";
import { RequestThread } from "./RequestThread";
import RaiseRequestForm from "./staff/RaiseRequestForm";
import DecisionPanel from "./staff/DecisionPanel";
import FirmSnapshot from "./staff/FirmSnapshot";
import StaffChecklist from "./staff/StaffChecklist";
import StaffTimeline from "./staff/StaffTimeline";
import StatusTag from "./StatusTag";
import { Banner, Button, ButtonLink, Disclosure, EmptyState, Head, Panel, StatusLine, usePageTitle } from "./ui";

// Right column: sticky beside the main column on wide screens, above it on medium ones (plan 6.4).
const LAYOUT_CSS = "@media (min-width:1101px){.sw-side{position:sticky;top:64px;align-self:start;max-height:calc(100vh - 80px);overflow-y:auto}}@media (max-width:1100px){.sw-side{order:-1}}";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function StaffWorkspace({ applicationId }: { applicationId: string }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const now = useMemo(() => new Date().toISOString(), []);
  const today = useMemo(() => istDate(now), [now]);
  const view = useMemo(() => staffApplicationView(db, session, applicationId, now), [db, session, applicationId, now]);
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState("");
  usePageTitle(view ? `${view.id} · ${view.firmName}` : "Application");

  if (!view) {
    return (
      <div className="stack">
        <Head title="Application not found" />
        <Panel>
          <EmptyState title="This application is not available" action={<ButtonLink href="/applications" variant="primary">Back to applications</ButtonLink>}>
            It may not exist, may still be a draft on the firm&apos;s side, or may have been sent to another facility.
          </EmptyState>
        </Panel>
      </div>
    );
  }

  const att = view.attention;
  const attention: string[] = [];
  if (att.repliesToCheck > 0) attention.push(plural(att.repliesToCheck, "reply to check", "replies to check"));
  if (att.skipRequestsToDecide > 0) attention.push(plural(att.skipRequestsToDecide, "skip request to decide", "skip requests to decide"));

  return (
    <div className="stack">
      <style>{LAYOUT_CSS}</style>
      <Head
        eyebrow={view.firmName}
        title={view.id}
        sub={<>
          {view.productName}{view.tests.length ? ` · ${view.tests.join(", ")}` : ""} · {view.schemeLabel}
          <br />
          {view.submittedAt ? `Submitted ${formatDate(view.submittedAt)} · ` : ""}Checklist {view.checklistLabel}
        </>}
        right={<StatusTag subject={{ kind: "application", status: view.status, awaitingFirm: view.awaitingFirm }} viewer="facility" />}
      />

      <div className="grid g-73">
        <div className="stack sw-main">
          {attention.length > 0 ? <Banner tone="warn" title="Needs your attention:" role="note">{attention.join(" · ")}</Banner> : null}

          <Panel
            title="Requests"
            meta="Open first"
            actions={view.canRaiseRequest && !asking ? <Button onClick={() => { setAsking(true); setSent(""); }}>Ask for a document</Button> : undefined}
          >
            {asking ? (
              <RaiseRequestForm
                applicationId={view.id} today={today} viewer={view.viewer} roles={view.requestRoles}
                onSent={(m) => { setAsking(false); setSent(m); }} onCancel={() => setAsking(false)}
              />
            ) : null}
            <div className="pb stack">
              <StatusLine>{sent}</StatusLine>
              {view.requests.open.length === 0 && view.requests.closed.length === 0 ? (
                <p className="muted">You have not asked the firm for anything yet. Use “Ask for a document” to request a file or an answer.</p>
              ) : null}
              {view.requests.open.map((r) => <RequestThread key={r.id} applicationId={view.id} requestId={r.id} viewer="staff" />)}
              {view.requests.closed.length > 0 ? (
                <Disclosure summary={`Closed requests (${view.requests.closed.length})`}>
                  <div className="stack">
                    {view.requests.closed.map((r) => <RequestThread key={r.id} applicationId={view.id} requestId={r.id} viewer="staff" />)}
                  </div>
                </Disclosure>
              ) : null}
            </div>
          </Panel>

          <StaffChecklist applicationId={view.id} stages={view.stages} notApplicable={view.notApplicable} />
        </div>

        <aside className="stack sw-side" aria-label="Decision, firm and activity">
          <DecisionPanel applicationId={view.id} view={view} />
          <FirmSnapshot snapshot={view.snapshot} submittedAt={view.submittedAt} />
          <StaffTimeline rows={view.timeline} />
        </aside>
      </div>
    </div>
  );
}
