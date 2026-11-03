"use client";
// One reserved window (docs/plan.md 6.5, M4-02): stepper and header, the one action for the current step, then the
// screens other tasks own: slot requests (M4-03), the queue (M4-06) and the allocation (M4-05).
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { WindowAllocation } from "@/components/WindowAllocation";
import { WindowQueue } from "@/components/WindowQueue";
import { WindowRequests } from "@/components/WindowRequests";
import { Alert, Button, Disclosure, EmptyState, Head, Panel, StatusLine } from "@/components/ui";
import ConfirmDialog from "@/components/ConfirmDialog";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import { ruleExtras, ruleLines, DEFAULTS_TAG, isDefaultRule } from "@/lib/domain/views/rule";
import { windowPage } from "@/lib/domain/views/windows";

const relative = (n: number): string => (n > 0 ? `in ${n} ${n === 1 ? "day" : "days"}` : n === 0 ? "today" : `${-n} ${n === -1 ? "day" : "days"} ago`);

function WindowView({ id }: { id: string }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const page = useMemo(() => windowPage(db, session, id, today), [db, session, id, today]);
  const [confirm, setConfirm] = useState<"open" | "close" | null>(null);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState("");

  if (!page) {
    return (
      <>
        <Head title="Reserved window" />
        <Panel><EmptyState title="This window is not available to you." action={<Link href="/windows" className="btn">Reserved windows</Link>} /></Panel>
      </>
    );
  }
  const { window: w, facility, rule, steps } = page;

  async function act() {
    if (!confirm) return;
    setBusy(true); setAlert("");
    try {
      await dispatch(confirm === "open" ? "openWindow" : "closeWindow", { windowId: w.id });
      setConfirm(null);
    } catch (err) {
      setConfirm(null);
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  const accepting = w.status === "draft" || w.status === "open";
  const actionLabel = page.nextAction === "open" ? "Open for requests" : "Close the window";

  return (
    <>
      <Head
        eyebrow={<><Link href="/windows">Reserved windows</Link></>}
        title={w.id}
        sub={<>{facility.name} · {page.quarterLabel} · {w.days.map((d) => formatDate(d)).join(", ")} · {w.dayHours} h per day</>}
        right={<StatusTag subject={{ kind: "window", status: w.status }} />}
      />

      <Panel>
        <div className="pb stack">
          <ol className="stepper" aria-label="Window progress">
            {steps.map((s) => (
              <li key={s.status} className={s.state === "done" ? "done" : undefined} aria-current={s.state === "current" ? "step" : undefined}>
                {s.label}{s.state === "done" ? <span className="visually-hidden"> (done)</span> : null}
              </li>
            ))}
          </ol>
          <p>
            {accepting
              ? <>Requests close {formatDate(w.closesOn)} ({relative(page.closesInDays)}).</>
              : <>Requests closed {formatDate(w.closesOn)}.</>}
          </p>
          {rule ? (
            <div>
              <p>
                <b>Rule in force: v{page.ruleVersion}</b>{isDefaultRule(rule) ? <> <span className="small muted">({DEFAULTS_TAG})</span></> : null}
              </p>
              <Disclosure summary="How the order is decided">
                <ul>{[...ruleLines(rule.weights).map((l) => l.sentence), ...ruleExtras(rule)].map((l) => <li key={l}>{l}</li>)}</ul>
              </Disclosure>
            </div>
          ) : null}
          {page.nextAction ? (
            <div className="row">
              <Button variant="primary" onClick={() => setConfirm(page.nextAction)}>{actionLabel}</Button>
            </div>
          ) : null}
          <Alert>{alert}</Alert>
          <StatusLine>{busy ? "Saving…" : ""}</StatusLine>
        </div>
      </Panel>

      {w.status === "draft" ? (
        <p className="notice">This window is a draft. Firms cannot see it until you open it for requests.</p>
      ) : null}

      {w.status === "open" ? (
        <>
          <WindowRequests windowId={w.id} />
          <WindowQueue windowId={w.id} />
        </>
      ) : null}
      {w.status === "closed" ? (
        <>
          <WindowRequests windowId={w.id} />
          <WindowAllocation windowId={w.id} />
          <WindowQueue windowId={w.id} />
        </>
      ) : null}
      {w.status === "proposed" || w.status === "published" ? (
        <>
          <WindowAllocation windowId={w.id} />
          <WindowQueue windowId={w.id} />
          <WindowRequests windowId={w.id} />
        </>
      ) : null}

      <ConfirmDialog
        open={!!confirm} title={confirm === "open" ? `Open ${w.id} for requests?` : `Close ${w.id}?`}
        confirmLabel={confirm === "open" ? "Open for requests" : "Close window"} busyLabel={confirm === "open" ? "Opening…" : "Closing…"} busy={busy}
        onConfirm={() => void act()} onCancel={() => setConfirm(null)}
      >
        {confirm === "open"
          ? <p>Firms with an approved application at {facility.name} can then ask for a slot until {formatDate(w.closesOn)}.</p>
          : <p>Firms can no longer ask for a slot. You can then run the allocation.</p>}
      </ConfirmDialog>
    </>
  );
}

export default function WindowPageRoute() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  return (
    <Shell title={id || "Reserved window"} crumbs={[{ label: "Reserved windows", href: "/windows" }, { label: id }]}>
      <WindowView id={id} />
    </Shell>
  );
}
