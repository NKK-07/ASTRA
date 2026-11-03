"use client";
// Reserved windows (docs/plan.md 6.1, M4-02): the list for the person's organisation. The range authority of a proof range
// also creates windows here; firms see only windows of facilities that approved one of their applications.
import Link from "next/link";
import { useMemo } from "react";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import WindowForm from "@/components/WindowForm";
import { EmptyState, Head, Panel } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { windowsList } from "@/lib/domain/views/windows";

function emptyFor(list: ReturnType<typeof windowsList>): { title: string; body: string } {
  if (list.notProofRange) return { title: "Reserved windows apply to proof ranges only (SOP).", body: "Agree trial dates directly with approved applicants." };
  if (list.viewer === "firm") return { title: "No reserved windows available to you", body: "Windows appear here once a proof range has approved one of your applications and opened a window." };
  if (list.viewer === "oversight") return { title: "No reserved windows created yet.", body: "" };
  return { title: "No reserved windows yet", body: "Create one window per quarter. The SOP reserves three days per quarter at proof ranges for developmental projects." };
}

function Windows() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const list = useMemo(() => windowsList(db, session), [db, session]);
  const showNames = list.viewer !== "staff";
  const empty = emptyFor(list);

  return (
    <>
      <Head eyebrow="Reserved windows" title="Reserved windows" />
      <Panel title={list.rows.length ? `Windows (${list.rows.length})` : undefined}>
        {list.rows.length === 0 ? (
          <EmptyState title={empty.title}>{empty.body}</EmptyState>
        ) : (
          <div className="tw">
            <table>
              <caption className="visually-hidden">Reserved windows, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Window</th>{showNames ? <th scope="col">Facility</th> : null}<th scope="col">Quarter</th><th scope="col">Days</th>
                  <th scope="col">Hours per day</th><th scope="col">Requests close</th><th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((w) => (
                  <tr key={w.id}>
                    <th scope="row"><Link href={`/windows/${encodeURIComponent(w.id)}`}>{w.id}</Link></th>
                    {showNames ? <td>{w.facilityName}</td> : null}
                    <td>{w.quarter}</td>
                    <td>{w.days.map((d) => formatDate(d)).join(", ")}</td>
                    <td>{w.dayHours}</td>
                    <td>{formatDate(w.closesOn)}</td>
                    <td><StatusTag subject={{ kind: "window", status: w.status }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {list.canManage ? <WindowForm /> : null}
    </>
  );
}

export default function WindowsPage() {
  return (
    <Shell title="Reserved windows">
      <Windows />
    </Shell>
  );
}
