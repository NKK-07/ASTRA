"use client";
// The queue of the facility's open and closed windows as it would be under the weights being edited (docs/plan.md
// M4-07). Recalculated on every keystroke from the form values; nothing is saved here.
import { useMemo } from "react";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import type { RuleInput } from "@/lib/core/scheduler";
import { rulePreview, type PreviewRow } from "@/lib/domain/views/rulePreview";
import { EmptyState, Tag } from "./ui";

/** "Up 2 places" for people, with the arrow form as the visible text. */
function Change({ row }: { row: PreviewRow }) {
  const c = row.change;
  return (
    <>
      <span aria-hidden="true">{c.label}</span>
      <span className="visually-hidden">{c.words}</span>
    </>
  );
}

function Place({ now, edited }: { now: string; edited: string }) {
  return <>{edited}{now !== edited ? <span className="small muted"> (now {now})</span> : null}</>;
}

export default function RulePreview({ edited }: { edited: RuleInput }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const preview = useMemo(() => rulePreview(db, session, edited), [db, session, edited]);
  if (!preview) return null;

  return (
    <section className="stack" aria-labelledby="rule-preview-title">
      <div>
        <h3 id="rule-preview-title">Preview with these weights</h3>
        <p className="hint">Compared with rule v{preview.currentVersion}. Nothing is saved until you confirm.</p>
      </div>
      <div className="stack">
        {!preview.valid ? (
          <EmptyState title="The preview needs valid weights">Correct the values above to see how the queues would change.</EmptyState>
        ) : preview.windows.length === 0 ? (
          <EmptyState title="No open or closed windows">The preview appears when the facility has a window that is open for requests or closed and waiting for an allocation.</EmptyState>
        ) : (
          preview.windows.map((w) => (
            <section key={w.windowId} className="stack" aria-label={`Window ${w.windowId}`}>
              <h4>
                {w.windowId} <Tag>{w.status === "open" ? "Open for requests" : "Closed"}</Tag>{" "}
                <span className="small muted">{formatDate(w.days[0])} to {formatDate(w.days[w.days.length - 1])}</span>
              </h4>
              {w.rows.length === 0 ? (
                <p className="small muted">No slot requests in this window yet.</p>
              ) : (
                <div className="tw">
                  <table>
                    <caption className="visually-hidden">Queue of window {w.windowId} under the edited weights</caption>
                    <thead>
                      <tr>
                        <th scope="col" className="num">Position</th><th scope="col">Request</th>
                        <th scope="col" className="num">Points now</th><th scope="col" className="num">Points with these weights</th>
                        <th scope="col">Position change</th><th scope="col">Place</th>
                      </tr>
                    </thead>
                    <tbody>
                      {w.rows.map((r) => (
                        <tr key={r.requestId}>
                          <td className="num">{r.position}</td>
                          <th scope="row">{r.item}</th>
                          <td className="num">{r.pointsNow}</td><td className="num">{r.pointsEdited}</td>
                          <td><Change row={r} /></td>
                          <td><Place now={r.placeNow} edited={r.placeEdited} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))
        )}
      </div>
    </section>
  );
}
