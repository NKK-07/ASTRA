"use client";
// Applications (docs/plan.md 6.1, M3-06). A firm sees its own applications; a facility's reviewers see an inbox of everything
// submitted to the facility, oldest first, with a chip per status. Both read through views/inbox.ts.
import Link from "next/link";
import { useMemo } from "react";
import Shell from "@/components/Shell";
import { NoAccess } from "@/components/Guard";
import StatusTag from "@/components/StatusTag";
import { ButtonLink, EmptyState, Head, Panel } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useQuery } from "@/lib/client/query";
import { useApp } from "@/lib/client/store";
import type { DisplayStatus } from "@/lib/domain/views/application";
import { applicationInbox, parseInboxFilter, type InboxRow } from "@/lib/domain/views/inbox";

const tagSubject = (status: DisplayStatus) =>
  status === "awaiting_firm"
    ? ({ kind: "application", status: "submitted", awaitingFirm: true } as const)
    : ({ kind: "application", status } as const);

function Rows({ rows, side }: { rows: InboxRow[]; side: "firm" | "facility" }) {
  return (
    <div className="tw">
      <table>
        <caption className="visually-hidden">{side === "firm" ? "Your applications, newest first" : "Applications to your facility, oldest submitted first"}</caption>
        <thead>
          <tr>
            <th scope="col">Application</th>
            <th scope="col">{side === "firm" ? "Facility" : "Firm"}</th>
            <th scope="col">Product</th>
            <th scope="col">Tests</th>
            <th scope="col">Submitted</th>
            <th scope="col">Status</th>
            <th scope="col" className="r">Open requests</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td><Link href={r.href} className="mono">{r.id}</Link></td>
              <td>{r.counterparty}</td>
              <td>{r.productName}</td>
              <td>{r.tests.join(", ")}</td>
              <td>{r.submittedAt ? formatDate(r.submittedAt) : <span className="muted">Not submitted</span>}</td>
              <td><StatusTag subject={tagSubject(r.status)} viewer={side} /></td>
              <td className="r">{r.openRequests > 0 ? r.openRequests : <span className="muted">None</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ApplicationsPage() {
  const query = useQuery();
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const filter = parseInboxFilter(query.status);
  const view = useMemo(() => applicationInbox(db, session, filter), [db, session, filter]);

  if (!view) {
    return (
      <Shell title="Applications">
        <NoAccess />
      </Shell>
    );
  }

  const firm = view.side === "firm";
  return (
    <Shell title="Applications">
      <Head
        title="Applications"
        sub={firm ? "Your applications to facilities, newest first." : "Applications submitted to your facility, oldest first. Drafts are never shown."}
        right={firm ? <ButtonLink href="/facilities" variant="primary">Find a facility</ButtonLink> : undefined}
      />
      {!firm && view.total > 0 ? (
        <nav aria-label="Filter by status">
          <ul className="filters">
            {view.chips.map((c) => (
              <li key={c.filter}>
                <Link href={c.filter === "all" ? "/applications" : `/applications?status=${c.filter}`} aria-current={c.filter === filter ? "true" : undefined}>
                  {c.label} <span className="n">{c.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <Panel title={firm ? "Your applications" : "Inbox"} meta={`${view.rows.length} ${view.rows.length === 1 ? "application" : "applications"}`}>
        {view.empty ? (
          <EmptyState title={view.empty.title} action={view.empty.action ? <ButtonLink href={view.empty.action.href} variant="primary">{view.empty.action.label}</ButtonLink> : undefined}>
            {view.empty.body}
          </EmptyState>
        ) : (
          <Rows rows={view.rows} side={view.side} />
        )}
      </Panel>
    </Shell>
  );
}
