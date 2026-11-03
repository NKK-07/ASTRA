"use client";
// The firm's side of document requests and the application's activity panel (docs/plan.md 6.5, M3-08).
// Section 3 "Asked by the facility": requests that wait for the firm, then those it has answered, each with its thread and an
// inline reply while it waits. Section 6 "Closed requests": skipped and withdrawn requests as history.
// Open requests appear here once and nowhere else on the page.
import { useMemo } from "react";
import { formatDateTime } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { applicationActivity, applicationRequests, requestThreadView } from "@/lib/domain/views/requestThread";
import { istDate } from "@/lib/core/dates";
import { RequestThread } from "./RequestThread";
import { statusInfo } from "./StatusTag";
import { Disclosure, EmptyState, Panel, Tag } from "./ui";

export type FirmRequestsPart = "open" | "closed" | "all";

/**
 * `part` picks section 3 ("open") or section 6 ("closed"). The default "all" renders section 3 and then section 6, for a
 * page that places both together; a page that separates them renders `FirmRequests part="open"` and `ClosedRequests`.
 */
export function FirmRequests({ applicationId, part = "all" }: { applicationId: string; part?: FirmRequestsPart }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const ids = useMemo(() => (db ? applicationRequests(db, session, applicationId) : null), [db, session, applicationId]);
  if (!ids) return null;

  return (
    <>
      {part !== "closed" ? (
        <Panel title="Asked by the facility" meta={ids.waiting ? `${ids.waiting} waiting for you` : undefined}>
          {ids.open.length === 0 ? (
            <EmptyState title="Nothing asked of you">If the facility asks for a document or an answer, it appears here with a place to reply.</EmptyState>
          ) : (
            <div className="pb stack">
              {ids.open.map((id) => <RequestThread key={id} applicationId={applicationId} requestId={id} viewer="firm" />)}
            </div>
          )}
        </Panel>
      ) : null}
      {part !== "open" ? <ClosedRequests applicationId={applicationId} /> : null}
    </>
  );
}

/** Section 6: history. Renders nothing when there are no closed requests. */
export function ClosedRequests({ applicationId }: { applicationId: string }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const today = istDate(new Date().toISOString());
  const rows = useMemo(() => {
    const ids = db ? applicationRequests(db, session, applicationId) : null;
    if (!db || !ids) return [];
    return ids.closed.flatMap((id) => {
      const t = requestThreadView(db, session, applicationId, id, today);
      return t ? [{ id, what: t.what, status: t.status }] : [];
    });
  }, [db, session, applicationId, today]);
  if (rows.length === 0) return null;

  return (
    <Panel title="Closed requests" meta={`${rows.length}`}>
      <div className="pb stack">
        {rows.map((r) => {
          const s = statusInfo({ kind: "request", status: r.status }, "firm");
          return (
            <Disclosure key={r.id} summary={<>{r.what} <Tag tone={s.tone}>{s.label}</Tag></>}>
              <RequestThread applicationId={applicationId} requestId={r.id} viewer="firm" />
            </Disclosure>
          );
        })}
      </div>
    </Panel>
  );
}

/** The activity panel (plan M3-08): `visibleAudit` scoped to the application. Rendered by FirmWorkspace's right column. */
export function ActivityPanel({ applicationId }: { applicationId: string }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const rows = useMemo(() => (db ? applicationActivity(db, session, applicationId) : []), [db, session, applicationId]);

  return (
    <Panel title="Activity" meta={rows.length ? `${rows.length}` : undefined}>
      {rows.length === 0 ? (
        <EmptyState title="No activity yet">What happens on this application is listed here, newest first.</EmptyState>
      ) : (
        <ol className="pb file-list" aria-label="Activity on this application, newest first">
          {rows.map((r) => (
            <li key={r.seq}>
              <p>{r.action}</p>
              <p className="small muted">
                {r.who ? `${r.who.name}${r.who.org ? `, ${r.who.org}` : ""}` : "No account"} · {formatDateTime(r.at)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
