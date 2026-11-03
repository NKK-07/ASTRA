"use client";
// The decision panel (docs/plan.md 3.4, 6.5, M3-10): approve (with a reason when required requests are still open), reject
// (category and a note of at least 10 characters), and "Open a stage early". The buttons stay visible and are disabled with
// the reason in words when the viewer cannot decide, for example when they also belong to the applicant firm.
import { useState } from "react";
import { STAGE_LABELS } from "@/lib/core/checklist";
import { formatDateTime } from "@/lib/client/format";
import { dispatch } from "@/lib/client/store";
import type { Stage } from "@/lib/core/checklist";
import type { RejectionCategory } from "@/lib/domain/types";
import { REJECTION_LABELS, REJECTION_ORDER, type StaffApplicationView } from "@/lib/domain/views/staffApplication";
import ConfirmDialog from "../ConfirmDialog";
import { Alert, Banner, Button, Panel, Select, StatusLine, Textarea } from "../ui";

const STAGE_BUTTON: Record<Stage, string> = {
  apply: "", after_approval: "Open “After you approve” now", before_trial: "Open “Before the trial” now", after_trial: "Open “After the trial” now"
};
const STAGE_PHRASE: Record<Stage, string> = {
  apply: "", after_approval: "the lines for after approval", before_trial: "the lines for before the trial", after_trial: "the lines for after the trial"
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function DecisionPanel({ applicationId, view }: { applicationId: string; view: StaffApplicationView }) {
  const d = view.decision;
  const [dialog, setDialog] = useState<"approve" | "reject" | { stage: Stage } | null>(null);
  const [note, setNote] = useState("");
  const [override, setOverride] = useState("");
  const [category, setCategory] = useState<RejectionCategory | "">("");
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState("");
  const [done, setDone] = useState("");

  const close = () => { if (!busy) { setDialog(null); setNote(""); setOverride(""); setCategory(""); } };

  async function run(action: () => Promise<unknown>, message: string) {
    if (busy) return;
    setBusy(true); setAlert(""); setDone("");
    try {
      await action();
      setDone(message);
      setDialog(null); setNote(""); setOverride(""); setCategory("");
    } catch (e) {
      setDialog(null);
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  const overrideNeeded = d.openRequiredCount > 0;
  const approve = () => run(
    () => dispatch("approveApplication", { applicationId, ...(note.trim() ? { note } : {}), ...(overrideNeeded ? { overrideReason: override } : {}) }),
    "Approved. The firm sees it now, and the lines for after approval and before the trial are open."
  );
  const reject = () => run(() => dispatch("rejectApplication", { applicationId, category: category as RejectionCategory, note }), "Rejected. The firm sees the category and your note.");
  const openStage = (stage: Stage) => run(() => dispatch("openStage", { applicationId, stage }), `Opened ${STAGE_PHRASE[stage]} for the firm.`);

  const stage = typeof dialog === "object" && dialog ? dialog.stage : null;

  return (
    <Panel title="Decision">
      <div className="pb stack">
        {d.decided ? (
          <Banner tone={d.decided.kind === "approved" ? "ok" : "danger"} title={d.decided.kind === "approved" ? "Approved" : "Rejected"}>
            by {d.decided.byName} on {formatDateTime(d.decided.at)}.
            {d.decided.categoryLabel ? <> Reason: {d.decided.categoryLabel}.</> : null} {d.decided.note}
            {d.decided.overrideReason ? <> Approved with required requests open: {d.decided.overrideReason}</> : null}
          </Banner>
        ) : (
          <>
            <div className="row">
              <Button variant="primary" disabled={!d.canAct} onClick={() => setDialog("approve")} aria-describedby={d.disabledReason ? "decision-why" : undefined}>Approve</Button>
              <Button variant="danger" disabled={!d.canAct} onClick={() => setDialog("reject")} aria-describedby={d.disabledReason ? "decision-why" : undefined}>Reject</Button>
            </div>
            {d.disabledReason ? <p id="decision-why" className="small">{d.disabledReason}</p> : null}
            {d.canAct && d.openRequiredCount > 0 ? (
              <p className="small muted">{plural(d.openRequiredCount, "required request is", "required requests are")} still open. Approving needs a reason.</p>
            ) : null}
          </>
        )}

        {view.stages.some((s) => s.stage !== "apply" && !s.opened) ? (
          <div className="stack">
            <h3 className="small-title">Open a stage early</h3>
            <p className="small muted">Lets the firm see and answer a later stage before the application is approved.</p>
            {d.openableStages.length > 0 ? (
              <div className="row">
                {d.openableStages.map((s) => <Button key={s} onClick={() => setDialog({ stage: s })}>{STAGE_BUTTON[s]}</Button>)}
              </div>
            ) : (
              <p className="small">
                {d.disabledReason ?? (view.status === "approved" || view.status === "completed" ? "Nothing more to open yet." : "This application is already decided, so stages open as work continues.")}
              </p>
            )}
          </div>
        ) : null}

        <Alert>{alert}</Alert>
        <StatusLine>{busy ? "Saving…" : done}</StatusLine>
      </div>

      <ConfirmDialog open={dialog === "approve"} title="Approve this application?" confirmLabel="Approve" busyLabel="Approving…" busy={busy}
        confirmDisabled={overrideNeeded && override.trim().length === 0} onConfirm={() => void approve()} onCancel={close}>
        <p>The firm is told straight away. The lines for after approval and before the trial open for them.</p>
        {overrideNeeded ? (
          <>
            <p><b>{plural(d.openRequiredCount, "required request is", "required requests are")} still open. Approve anyway?</b></p>
            <Textarea label="Why are you approving with them open?" required value={override} maxLength={500} onChange={(e) => setOverride(e.target.value)}
              hint="The firm and the audit log can see this reason." />
          </>
        ) : null}
        <Textarea label="Note to the firm" required={false} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </ConfirmDialog>

      <ConfirmDialog open={dialog === "reject"} title="Reject this application?" confirmLabel="Reject" busyLabel="Rejecting…" busy={busy} danger
        confirmDisabled={!category || note.trim().length < 10} onConfirm={() => void reject()} onCancel={close}>
        <p>The firm sees the category and your note. This ends the application.</p>
        <Select label="Reason" required value={category} onChange={(e) => setCategory(e.target.value as RejectionCategory | "")}>
          <option value="">Choose a reason</option>
          {REJECTION_ORDER.map((c) => <option key={c} value={c}>{REJECTION_LABELS[c]}</option>)}
        </Select>
        <Textarea label="Note to the firm" required value={note} maxLength={500} onChange={(e) => setNote(e.target.value)}
          hint="At least 10 characters. Say what the firm can do about it." />
      </ConfirmDialog>

      <ConfirmDialog open={!!stage} title={stage ? `Open “${STAGE_LABELS[stage]}” now?` : ""} confirmLabel="Open stage" busyLabel="Opening…" busy={busy}
        onConfirm={() => stage && void openStage(stage)} onCancel={close}>
        <p>The firm sees {stage ? STAGE_PHRASE[stage] : "these lines"} and can answer them now. You cannot close the stage again.</p>
      </ConfirmDialog>
    </Panel>
  );
}
