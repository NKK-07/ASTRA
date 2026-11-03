"use client";
// Trial records the signed-in person may see (docs/plan.md 6.1, M4-09): their firm's, their facility's, or all for oversight.
import Link from "next/link";
import { useMemo } from "react";
import Shell from "@/components/Shell";
import { EmptyState, Head, Panel, Tag } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { OUTCOME_LABELS, recordsList } from "@/lib/domain/views/records";

export default function RecordsPage() {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const rows = useMemo(() => (db ? recordsList(db, session) : []), [db, session]);
  return (
    <Shell title="Trial records">
      <Head title="Trial records" sub="Records open when a trial has a place in a published window. They are sealed once the result, the sign-offs and a file are in." />
      <Panel title="Records" meta={rows.length ? `${rows.length}` : undefined}>
        {rows.length === 0 ? (
          <EmptyState title="No trial records yet">A facility opens a record from a placement in a published window.</EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Trial records</caption>
              <thead><tr><th scope="col">Record</th><th scope="col">Firm and facility</th><th scope="col">Test</th><th scope="col">Date</th><th scope="col">State</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row"><Link href={`/records/${r.id}`} className="mono">{r.label}</Link></th>
                    <td>{r.firm}<div className="m">{r.facility}</div></td>
                    <td>{r.test}<div className="m">{r.product}</div></td>
                    <td className="num">{formatDate(r.date)}</td>
                    <td>
                      {r.sealed ? <Tag tone="ok">Sealed</Tag> : <Tag tone="a">Open</Tag>}{" "}
                      <span className="small muted">{r.outcome ? OUTCOME_LABELS[r.outcome] : "No result"}{r.sealed ? "" : `, ${r.signed} of ${r.required} sign-offs`}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </Shell>
  );
}
