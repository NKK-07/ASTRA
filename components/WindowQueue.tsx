"use client";
// The queue section of /windows/[id] (docs/plan.md 4.4, M4-06): the redacted queue, and for a firm the confirmation of
// its own requests once the allocation is published.
import { useMemo } from "react";
import { useApp } from "@/lib/client/store";
import { queueView } from "@/lib/domain/views/queue";
import QueueTable from "./QueueTable";
import { Banner, EmptyState, Panel } from "./ui";

export function WindowQueue({ windowId }: { windowId: string }) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const queue = useMemo(() => (db ? queueView(db, session, windowId) : null), [db, session, windowId]);
  if (!queue) return null;
  return (
    <>
      {queue.viewer === "firm" && queue.mode === "final" && queue.confirmations.length > 0 ? (
        <Panel title="Your places">
          <div className="pb stack">
            {queue.confirmations.map((c, i) => (
              <Banner key={i} tone={c.waitlisted ? "warn" : "ok"} title={c.waitlisted ? "Not placed." : "Confirmed."} role="status">
                {c.text}
              </Banner>
            ))}
          </div>
        </Panel>
      ) : null}
      <Panel title={queue.mode === "final" ? "Queue and places" : "Queue"} meta={`${queue.rows.length} ${queue.rows.length === 1 ? "request" : "requests"}`}>
        {queue.rows.length === 0 ? (
          <EmptyState title="No slot requests yet.">Requests appear here as firms make them.</EmptyState>
        ) : (
          <div className="pb"><QueueTable queue={queue} /></div>
        )}
      </Panel>
    </>
  );
}
