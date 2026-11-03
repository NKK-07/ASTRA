"use client";
// The firm's application workspace (docs/plan.md 6.5 "Firm application workspace", M3-07). Reading order is the plan's:
// header, the right column (rules, facility contact, activity), then the attention line, questions, "Asked by the
// facility" (FirmRequests, M3-08), Needed now, the lines that do not apply, and later stages. A draft ends with the sticky
// submit bar. Every change goes through dispatch(); this component reads only through views.
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { formatDate } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import { STAGE_LABELS, type MergedLine, type Stage } from "@/lib/core/checklist";
import { istDate } from "@/lib/core/dates";
import { rulings } from "@/lib/core/eligibility";
import { applicationView, type LineState } from "@/lib/domain/views/application";
import {
  attachableDocuments, attentionSummary, blockerLinks, lineStatusTag, neededProgress, workspaceExtras
} from "@/lib/domain/views/workspace";
import ConfirmDialog from "./ConfirmDialog";
import { sourceTag } from "./ChecklistView";
import { ActivityPanel, ClosedRequests, FirmRequests } from "./FirmRequests";
import RulingsList from "./RulingsList";
import StatusTag from "./StatusTag";
import { Alert, Banner, Button, ButtonLink, Disclosure, EmptyState, Head, Panel, StatusLine, Tag, usePageTitle } from "./ui";
import LineCard from "./workspace/LineCard";
import QuestionsPanel from "./workspace/QuestionsPanel";
import SubmitBar from "./workspace/SubmitBar";
import "./workspace/workspace.css";

/** Statuses in which the firm may still answer lines (a rejected or completed application is read-only). */
const OPEN_STATUSES = ["draft", "submitted", "under_review", "approved"];

/** When a later stage opens, in the words of 6.5. */
function opensWhen(stage: Stage, facilityName: string): string {
  return stage === "after_trial" ? "Opens after the trial." : `Opens when ${facilityName} approves your application.`;
}

/** A line that cannot be answered yet: later stages, and lines waiting for an answer to a question. */
function StaticLine({ state, note }: { state: LineState; note?: string }) {
  const { line } = state;
  const tag = lineStatusTag(state, line.effectiveRequirement);
  return (
    <li className="ws-line">
      <div className="ws-line-head">
        <h4 className="ws-line-name">{line.name}</h4>
        {note ? <Tag tone="i">{note}</Tag> : <Tag tone={tag.tone}>{tag.label}</Tag>}
        <span className="source-tag">{sourceTag(line)}</span>
      </div>
      <p className="small cl-why">{state.reason}</p>
      <p className="reason">{line.reason}</p>
    </li>
  );
}

export function FirmWorkspace({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const today = useMemo(() => istDate(new Date().toISOString()), []);
  const view = useMemo(() => applicationView(db, session, applicationId), [db, session, applicationId]);
  const extras = useMemo(() => workspaceExtras(db, session, applicationId), [db, session, applicationId]);
  const rulingList = useMemo(() => (extras ? rulings(extras.rulings) : []), [extras]);
  const docsFor = useCallback(
    (line: MergedLine) => attachableDocuments(db, session, applicationId, line, today),
    [db, session, applicationId, today]
  );

  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  usePageTitle(view ? `${view.application.id} · ${view.facilityName}` : "Application");

  if (!view || view.side !== "firm" || !extras) {
    return (
      <EmptyState as="h2" title="This application is not available"
        action={<ButtonLink href="/applications">Back to your applications</ButtonLink>}>
        It may have been deleted, or it belongs to another organisation.
      </EmptyState>
    );
  }

  const app = view.application;
  const draft = app.status === "draft";
  const open = OPEN_STATUSES.includes(app.status);
  const attention = attentionSummary(view);
  const progress = neededProgress(view.lines.neededNow);
  const links = draft ? blockerLinks(view) : [];
  const later = view.lines.later.filter((s) => s.lines.length > 0);
  const hidden = view.lines.notApplicable;
  const nothingNow = view.lines.neededNow.length === 0 && view.lines.undecided.length === 0;
  const officer = extras.contact;

  async function deleteDraft() {
    if (deleteBusy) return;
    setDeleteBusy(true); setDeleteError("");
    try {
      await dispatch("deleteDraft", { applicationId });
      router.push("/applications");
    } catch (e) {
      setDeleteError((e as Error).message || "Something went wrong. The draft was not deleted.");
      setDeleteBusy(false);
    }
  }

  return (
    <div className="ws">
      <div className="ws-head">
        <Head
          eyebrow={view.facilityName} title={app.id}
          sub={`${view.productName} · ${view.tests.map((t) => t.name).join(", ") || "No tests chosen"} · ${view.schemeLabel}`}
          right={
            <div className="row">
              <StatusTag subject={{ kind: "application", status: app.status, awaitingFirm: view.status === "awaiting_firm" }} viewer="firm" />
              {draft ? <Button variant="danger" onClick={() => { setDeleteError(""); setDeleting(true); }}>Delete draft</Button> : null}
            </div>
          } />
        <p className="small muted">
          {draft || !app.submittedAt
            ? <>Checklist that applies today: {view.checklistLabel}. It is fixed when you submit.</>
            : <>Checklist used: {view.checklistLabel}, fixed when you submitted on {formatDate(app.submittedAt)}.</>}
        </p>
      </div>

      <aside className="ws-side" aria-label="About this application">
        <Panel title="What the rules say">
          <RulingsList rulings={rulingList} />
        </Panel>
        <Panel title="Facility contact">
          <div className="pb ws-contact">
            <p><b>{officer.name}</b>, {officer.designation}</p>
            <p className="small muted">Nodal officer, {officer.facilityName}</p>
            <p><a href={`mailto:${officer.email}`}>{officer.email}</a></p>
            {officer.phone ? <p>{officer.phone}</p> : null}
          </div>
        </Panel>
        <ActivityPanel applicationId={applicationId} />
      </aside>

      <div className="ws-body">
        <StatusLine>{notice}</StatusLine>
        <Banner tone={attention.count > 0 ? "warn" : "ok"} title={attention.headline}>{attention.parts.join(" · ")}</Banner>

        <QuestionsPanel applicationId={applicationId} questions={view.questions} editable={draft} />

        <FirmRequests applicationId={applicationId} part="open" />

        <Panel title={progress.text}>
          {nothingNow ? (
            <EmptyState title="Nothing is needed from you at this stage">
              {later.length > 0 ? "Lines for later stages are listed below." : "The facility may ask for more later; it will show up under “Asked by the facility”."}
            </EmptyState>
          ) : (
            <ul className="ws-lines">
              {view.lines.neededNow.map((state) => (
                <LineCard key={state.line.mergedKey} applicationId={applicationId} state={state} draft={draft}
                  editable={open && (!state.frozen || state.reopened)} today={today} docsFor={docsFor} customRoles={extras.customRoles} />
              ))}
              {view.lines.undecided.map((state) => <StaticLine key={state.line.mergedKey} state={state} note="Depends on your answer" />)}
            </ul>
          )}
        </Panel>

        {hidden.length > 0 ? (
          <Disclosure summary={`${hidden.length} more ${hidden.length === 1 ? "line" : "lines"} in this checklist ${hidden.length === 1 ? "does" : "do"} not apply to your application. Show ${hidden.length === 1 ? "it" : "them"}.`}>
            <ul className="ws-lines">
              {hidden.map(({ line, reason }) => (
                <li key={line.mergedKey} className="ws-line">
                  <div className="ws-line-head">
                    <h4 className="ws-line-name">{line.name}</h4>
                    <span className="source-tag">{sourceTag(line)}</span>
                  </div>
                  <p className="small cl-why">{reason}</p>
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null}

        {later.length > 0 ? (
          <Panel title="Later stages" meta="Not needed yet">
            <div className="pb stack">
              {later.map(({ stage, lines }) => (
                <Disclosure key={stage} summary={`${STAGE_LABELS[stage]} (${lines.length} ${lines.length === 1 ? "line" : "lines"})`}>
                  <p className="small muted ws-note">{opensWhen(stage, view.facilityName)}</p>
                  <ul className="ws-lines">{lines.map((state) => <StaticLine key={state.line.mergedKey} state={state} />)}</ul>
                </Disclosure>
              ))}
            </div>
          </Panel>
        ) : null}
        <ClosedRequests applicationId={applicationId} />
      </div>

      {draft ? (
        <div className="ws-submit-wrap">
          <SubmitBar applicationId={applicationId} facilityName={view.facilityName} blockers={links} firmVerified={extras.firmVerified} onSubmitted={setNotice} />
        </div>
      ) : null}

      <ConfirmDialog open={deleting} title="Delete this draft?" confirmLabel="Delete draft" busyLabel="Deleting…" busy={deleteBusy} danger
        onConfirm={deleteDraft} onCancel={() => { if (!deleteBusy) setDeleting(false); }}>
        <p>{app.id} and everything you entered in it are removed. The number is not used again. Your documents and products stay.</p>
        <Alert>{deleteError}</Alert>
      </ConfirmDialog>
    </div>
  );
}
