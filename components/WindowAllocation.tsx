"use client";
// The allocation part of /windows/[id] (docs/plan.md 3.6, 6.5, M4-05). Closed: "Run allocation". Proposed: the schedule,
// bump and reinstate with a reason, run again, publish. Published: the read-only schedule and "Re-check this schedule".
// The browser computes the allocation to show it; addProposal recomputes everything itself before storing.
// Review S8: shown are set-up hours saved and trials fitted, never a trials-gained count.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import ConfirmDialog from "./ConfirmDialog";
import ScheduleTables, { type RowTarget } from "./ScheduleTables";
import { Alert, Banner, Button, Disclosure, EmptyState, Panel, StatusLine, Textarea } from "./ui";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { istDate } from "@/lib/core/dates";
import { allocationRun, proposalState, recheck, type RecheckResult } from "@/lib/domain/views/allocation";
import { MIN_BUMP_REASON } from "@/lib/domain/commands/allocation";
import { fmtHours, scheduleView, type RunView } from "@/lib/domain/views/schedule";

type Dialog = ({ kind: "bump" } | { kind: "reinstate" }) & RowTarget;

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function RunSummary({ run }: { run: RunView }) {
  return (
    <p>
      <b>Allocation run {run.no}</b> · rule v{run.ruleVersion} · {formatDateTime(run.at)} · {run.by}
      <br />
      {plural(run.placed, "trial")} fitted, {run.waitlisted} on the waitlist. Set-up hours saved by sharing: {fmtHours(run.setupHoursSaved)} h.
    </p>
  );
}

export function WindowAllocation({ windowId }: { windowId: string }) {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const view = useMemo(() => scheduleView(db, session, windowId, today), [db, session, windowId, today]);
  const win = db.windows.find((w) => w.id === windowId);
  const router = useRouter();

  const [busy, setBusy] = useState<"run" | "publish" | "change" | null>(null);
  const [alert, setAlert] = useState("");
  const [done, setDone] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [reason, setReason] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [checked, setChecked] = useState<RecheckResult | null>(null);

  if (!view || !win) return null;
  const state = proposalState(win);
  const run = view.current;
  const manage = view.canManage;

  async function runAllocation() {
    setBusy("run"); setAlert(""); setDone(""); setChecked(null);
    try {
      const fresh = useApp.getState().db!;
      const w = fresh.windows.find((x) => x.id === windowId)!;
      const local = allocationRun(fresh, w);
      if (!local) throw new Error("This facility has no priority rule.");
      const r = await dispatch("addProposal", { windowId, inputs: local.inputs, excluded: local.excluded });
      setDone(`Allocation run ${r.proposalNo} ready: ${local.result.placements.length} placed, ${local.result.waitlist.length} on the waitlist.`);
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(null); }
  }

  async function publish() {
    setBusy("publish"); setAlert(""); setDone("");
    try {
      await dispatch("publishWindow", { windowId });
      setPublishing(false);
      setDone("Published. Firms can now see their places.");
    } catch (e) {
      setPublishing(false);
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(null); }
  }

  async function change() {
    if (!dialog) return;
    setBusy("change"); setAlert(""); setDone("");
    try {
      await dispatch(dialog.kind, { requestId: dialog.requestId, reason });
      setDone(dialog.kind === "bump" ? "Bumped. Run the allocation again to see the new schedule." : "Reinstated. Run the allocation again to see the new schedule.");
      setDialog(null); setReason("");
    } catch (e) {
      setDialog(null); setReason("");
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(null); }
  }

  async function openRecord(t: { requestId: string; applicationId: string; testId: string }) {
    setAlert(""); setDone("");
    try {
      const r = await dispatch("createRecord", { applicationId: t.applicationId, testId: t.testId, slotRequestId: t.requestId });
      router.push(`/records/${r.recordId}`);
    } catch (e) {
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    }
  }

  function doRecheck() {
    const proposal = win!.proposals.find((p) => p.no === win!.publishedProposalNo);
    if (proposal) setChecked(recheck(useApp.getState().db!, win!, proposal));
  }

  const inputsNow = view.status === "closed" || view.status === "proposed" ? allocationRun(db, win) : null;
  const canRun = manage && (view.status === "closed" || view.status === "proposed");
  const published = view.status === "published";

  return (
    <>
      <Panel title="Allocation" meta={published && win.publishedAt ? `Published ${formatDate(win.publishedAt)}` : undefined}>
        <div className="pb stack">
          {view.hidden ? (
            <EmptyState title="The allocation has not been published yet.">You will see your place here once the range authority publishes it.</EmptyState>
          ) : null}

          {!view.hidden && !run && view.status === "closed" ? (
            manage ? (
              <p>Requests are closed. {inputsNow ? `${plural(inputsNow.inputs.length, "request")} will be put in order under rule v${inputsNow.rule.version}.` : ""}</p>
            ) : (
              <EmptyState title="The allocation has not been run yet.">The range authority runs it after requests close.</EmptyState>
            )
          ) : null}

          {run ? <RunSummary run={run} /> : null}

          {view.status === "proposed" && state.warning ? <Banner tone="warn" title="Out of date:" role="status">{state.warning.replace(/^Out of date: /, "")}</Banner> : null}

          {published && run ? (
            <Banner tone="ok" title="Published." role="status">
              Published on {win.publishedAt ? formatDateTime(win.publishedAt) : ""}{win.publishedBy ? ` by ${win.publishedBy.name}` : ""}. Nothing can change now.
            </Banner>
          ) : null}

          {canRun || (published && run) ? (
            <div className="row">
              {canRun ? (
                <Button variant={run ? "default" : "primary"} busy={busy === "run"} busyLabel="Running allocation…" disabled={!!inputsNow && inputsNow.inputs.length === 0}
                  onClick={() => void runAllocation()}>{run ? "Run allocation again" : "Run allocation"}</Button>
              ) : null}
              {manage && view.status === "proposed" && run ? (
                <Button variant="primary" disabled={!state.upToDate} onClick={() => setPublishing(true)}>Publish allocation run {run.no}</Button>
              ) : null}
              {published && run ? <Button onClick={doRecheck}>Re-check this schedule</Button> : null}
            </div>
          ) : null}
          {inputsNow && inputsNow.inputs.length === 0 && canRun ? <p className="small muted">There are no slot requests to allocate.</p> : null}
          {view.status === "proposed" && manage && !state.upToDate ? <p className="small muted">Run the allocation again before you publish.</p> : null}

          {checked ? <Banner tone={checked.matches ? "ok" : "danger"} title={checked.matches ? "Matches." : "Does not match."} role="status">{checked.message}</Banner> : null}

          <Alert>{alert}</Alert>
          <StatusLine>{busy === "run" ? "Running allocation…" : busy === "publish" ? "Publishing…" : done}</StatusLine>
        </div>
      </Panel>

      {run ? (
        <Panel title={`Schedule: allocation run ${run.no}`} meta={`${win.days.length} ${win.days.length === 1 ? "day" : "days"} · ${win.dayHours} h per day`}>
          <div className="pb">
            <ScheduleTables run={run} canChange={manage && view.status === "proposed" && run.no === win.proposals.length}
              onBump={(t) => { setReason(""); setDialog({ kind: "bump", ...t }); }} onReinstate={(t) => { setReason(""); setDialog({ kind: "reinstate", ...t }); }}
              showRecords={view.viewer === "staff" && published} onOpenRecord={(t) => void openRecord(t)} />
          </div>
        </Panel>
      ) : null}

      {!view.hidden && view.bumpedNow.length > 0 && !published ? (
        <Panel title="Bumped requests" meta="Left out of the next run">
          <div className="tw">
            <table>
              <caption className="visually-hidden">Requests that are bumped now</caption>
              <thead><tr><th scope="col">Request</th><th scope="col">Reason</th>{manage && view.status === "proposed" ? <th scope="col"><span className="visually-hidden">Action</span></th> : null}</tr></thead>
              <tbody>
                {view.bumpedNow.map((b) => (
                  <tr key={b.requestId}>
                    <th scope="row">{b.item}</th><td>{b.reason}</td>
                    {manage && view.status === "proposed" ? (
                      <td><Button variant="ghost" aria-label={`Reinstate ${b.item}`} onClick={() => { setReason(""); setDialog({ kind: "reinstate", requestId: b.requestId, item: b.item }); }}>Reinstate</Button></td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      {!view.hidden && view.bumpHistory.length > 0 ? (
        <Panel title="Bump history" meta={`${view.bumpHistory.length} ${view.bumpHistory.length === 1 ? "entry" : "entries"}`}>
          <div className="tw">
            <table>
              <caption className="visually-hidden">Every bump and reinstatement, oldest first. Nothing is ever removed.</caption>
              <thead><tr><th scope="col" className="num">Seq</th><th scope="col">Request</th><th scope="col">Action</th><th scope="col">Reason</th><th scope="col">By</th><th scope="col">When</th></tr></thead>
              <tbody>
                {view.bumpHistory.map((b) => (
                  <tr key={b.seq}>
                    <td className="num">{b.seq}</td><th scope="row">{b.item}</th><td>{b.action === "bump" ? "Bumped" : "Reinstated"}</td>
                    <td>{b.reason}</td><td>{b.by}</td><td>{formatDateTime(b.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : null}

      {view.runs.filter((r) => r !== run).length > 0 ? (
        <Panel title="Past runs" meta="Kept for the record">
          <div className="pb stack">
            {view.runs.filter((r) => r !== run).map((r) => (
              <Disclosure key={r.no} summary={`Allocation run ${r.no} · rule v${r.ruleVersion} · ${r.placed} placed, ${r.waitlisted} on the waitlist`}>
                <RunSummary run={r} />
                <ScheduleTables run={r} />
              </Disclosure>
            ))}
          </div>
        </Panel>
      ) : null}

      <ConfirmDialog
        open={!!dialog} title={dialog?.kind === "bump" ? "Bump this request?" : "Reinstate this request?"}
        confirmLabel={dialog?.kind === "bump" ? "Bump" : "Reinstate"} busyLabel={dialog?.kind === "bump" ? "Bumping…" : "Reinstating…"}
        busy={busy === "change"} confirmDisabled={reason.trim().length < MIN_BUMP_REASON} danger={dialog?.kind === "bump"}
        onConfirm={() => void change()} onCancel={() => { setDialog(null); setReason(""); }}
      >
        <p>{dialog?.item}</p>
        <p className="small muted">
          {dialog?.kind === "bump"
            ? "The request is left out of the next run. The bump stays in the history. Run the allocation again afterwards."
            : "The request goes back into the next run. The reinstatement is added to the history. Run the allocation again afterwards."}
        </p>
        <Textarea label="Reason" required maxLength={300} rows={3} value={reason} onChange={(e) => setReason(e.target.value)}
          hint={`At least ${MIN_BUMP_REASON} characters. Everyone who can see the history reads it.`} />
      </ConfirmDialog>

      <ConfirmDialog
        open={publishing} title={`Publish allocation run ${run?.no ?? ""}?`} confirmLabel="Publish" busyLabel="Publishing…" busy={busy === "publish"}
        onConfirm={() => void publish()} onCancel={() => setPublishing(false)}
      >
        <p>Firms will see their places. After you publish, nothing about this window can change and it cannot be reopened.</p>
        {run ? <p className="small muted">{plural(run.placed, "trial")} fitted, {run.waitlisted} on the waitlist.</p> : null}
      </ConfirmDialog>
    </>
  );
}
