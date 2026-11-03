"use client";
// Activity on this application, newest first, from the audit entries this facility is allowed to see (docs/plan.md 4.4).
import { formatDateTime } from "@/lib/client/format";
import type { AuditRow } from "@/lib/domain/views/audit";
import { Panel } from "../ui";

export default function StaffTimeline({ rows }: { rows: AuditRow[] }) {
  return (
    <Panel title="Activity">
      {rows.length === 0 ? (
        <p className="pb muted">Nothing has happened on this application yet.</p>
      ) : (
        <ol className="history">
          {rows.map((r) => (
            <li key={r.seq}>
              <p>{r.action}</p>
              <p className="small muted">{r.who ? `${r.who.name}${r.who.roles ? ` (${r.who.roles})` : ""} · ${r.who.org}` : "Unknown person"} · {formatDateTime(r.at)}</p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
