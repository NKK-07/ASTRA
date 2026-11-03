"use client";
// The firm's access log (docs/plan.md 4.3, 6.1 "/firm/access-log", T-028, DES-29): who outside the firm opened or downloaded
// one of its files, newest first, grouped by day, optionally for one application. Opening your own files is never logged.
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";
import { EmptyState, Head, Panel, Select } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useQuery } from "@/lib/client/query";
import { useApp } from "@/lib/client/store";
import { ACCESS_LOG_EMPTY, ACCESS_LOG_INTRO, accessLogView } from "@/lib/domain/views/accessLog";

function AccessLog() {
  const router = useRouter();
  const { application } = useQuery();
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const model = useMemo(() => accessLogView(db, session, application), [db, session, application]);

  return (
    <>
      <Head title="Access log" sub={ACCESS_LOG_INTRO} />
      {!model || model.total === 0 ? (
        <Panel><EmptyState title={ACCESS_LOG_EMPTY} /></Panel>
      ) : (
        <>
          {model.applications.length > 0 ? (
            <div className="pb">
              <Select label="Show" required={false} value={model.applicationId ?? ""}
                onChange={(e) => router.replace(e.target.value ? `/firm/access-log?application=${encodeURIComponent(e.target.value)}` : "/firm/access-log")}>
                <option value="">All files</option>
                {model.applications.map((a) => <option key={a.id} value={a.id}>Application {a.label}</option>)}
              </Select>
            </div>
          ) : null}
          <div className="stack">
            {model.days.map((day) => (
              <Panel key={day.date} title={formatDate(day.date)} meta={`${day.rows.length} ${day.rows.length === 1 ? "opening" : "openings"}`}>
                <div className="tw">
                  <table>
                    <caption className="visually-hidden">Files opened on {formatDate(day.date)}</caption>
                    <thead>
                      <tr><th scope="col">Time</th><th scope="col">Who</th><th scope="col">File</th><th scope="col">From</th><th scope="col">Action</th></tr>
                    </thead>
                    <tbody>
                      {day.rows.map((r) => (
                        <tr key={r.id}>
                          <td>{r.time}</td>
                          <td>
                            {r.who}
                            <div className="audit-who">{r.org}{r.roles ? ` · ${r.roles}` : ""}</div>
                          </td>
                          <td><span className="clamp2" title={r.file}>{r.file}</span></td>
                          <td><span className="clamp2" title={r.context}>{r.context}</span></td>
                          <td>{r.action}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function FirmAccessLogPage() {
  return (
    <Shell title="Access log" crumbs={[{ label: "Firm", href: "/firm" }, { label: "Access log" }]}>
      <RequireCap cap="firm.view_access_log">
        <AccessLog />
      </RequireCap>
    </Shell>
  );
}
