"use client";
// Audit log (docs/plan.md 4.4, 6.1 and M1-15): newest first, 100 per page, no cap on how many entries are kept.
// What a person sees depends on their organisation; the rules live in views/audit.ts.
import Link from "next/link";
import { useMemo } from "react";
import Shell from "@/components/Shell";
import { EmptyState, Head, Panel } from "@/components/ui";
import { formatDateTime } from "@/lib/client/format";
import { useQuery } from "@/lib/client/query";
import { useApp } from "@/lib/client/store";
import { auditPage } from "@/lib/domain/views/audit";

export default function AuditPage() {
  const query = useQuery();
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const requested = Number(query.page ?? "1");
  const page = useMemo(() => auditPage(db, session, requested), [db, session, requested]);

  return (
    <Shell title="Audit log">
      <Head title="Audit log" sub="What was done, by whom, newest first. Names and roles are as they were at the time." />
      <Panel title="Activity" meta={page.total ? `${page.total} ${page.total === 1 ? "entry" : "entries"}` : undefined}>
        {page.total === 0 ? (
          <EmptyState title="No activity yet">Actions you are allowed to see appear here, newest first.</EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Audit log, newest first</caption>
              <thead>
                <tr><th scope="col" className="r">#</th><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Target</th></tr>
              </thead>
              <tbody>
                {page.rows.map((r) => (
                  <tr key={r.seq}>
                    <td className="r mono">{r.seq}</td>
                    <td>{formatDateTime(r.at)}</td>
                    <td>
                      {r.who ? (
                        <>
                          <span title={r.who.name}>{r.who.name}</span>
                          <div className="audit-who">{r.who.org}{r.who.roles ? ` · ${r.who.roles}` : ""}</div>
                        </>
                      ) : <span className="muted">No account</span>}
                    </td>
                    <td><span className="clamp2" title={r.action}>{r.action}</span></td>
                    <td><span className="clamp2" title={r.target}>{r.target}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page.pages > 1 ? (
          <nav className="pb pager" aria-label="Audit log pages">
            {page.page > 1 ? <Link href={`/audit?page=${page.page - 1}`} className="btn">Newer</Link> : null}
            <span className="small muted">Page {page.page} of {page.pages}</span>
            {page.page < page.pages ? <Link href={`/audit?page=${page.page + 1}`} className="btn">Older</Link> : null}
          </nav>
        ) : null}
      </Panel>
    </Shell>
  );
}
