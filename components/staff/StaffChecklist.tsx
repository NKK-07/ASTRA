"use client";
// The checklist as the facility reads it (docs/plan.md 6.5 staff workspace, M3-09): by stage, each line with what the firm
// gave. Files open through FileLink with the application line as context, so every opening is checked and logged. A line the
// viewer may not open shows the lock text from the access policy ("Restricted to: Safety officer") and no file names.
// Skip requests (plan 6.6 "waiver") the viewer may decide carry their two buttons right on the line.
import { useState, type FormEvent } from "react";
import { REQUIREMENT_EDITOR_LABELS, TYPE_LABELS } from "@/lib/core/checklist";
import { formatDateTime } from "@/lib/client/format";
import { dispatch } from "@/lib/client/store";
import type { StaffLine, StaffLineStatus, StaffStage } from "@/lib/domain/views/staffApplication";
import FileLink from "../FileLink";
import { Alert, Button, Disclosure, Panel, StatusLine, Tag, Textarea, type Tone } from "../ui";

const STATUS_WORDS: Record<StaffLineStatus, { label: string; tone: Tone }> = {
  satisfied: { label: "Provided", tone: "ok" },
  missing: { label: "Not provided", tone: "s" },
  waiver_pending: { label: "Skip requested", tone: "a" },
  waived: { label: "Skip agreed", tone: "ok" }
};

function Lock() {
  return (
    <svg className="lock-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="10" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function SkipDecision({ applicationId, line }: { applicationId: string; line: StaffLine }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [done, setDone] = useState("");

  async function decide(accepted: boolean, e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setAlert(""); setDone("");
    if (!note.trim()) { setError(accepted ? "Say why you agree to skip it." : "Say what the firm should provide instead."); return; }
    setError(null);
    setBusy(accepted ? "yes" : "no");
    try {
      await dispatch("decideWaiver", { applicationId, mergedKey: line.mergedKey, accepted, note });
      setDone(accepted ? "Skip agreed. The firm sees your note." : "Skip refused. The firm is asked to provide it.");
      setNote("");
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(null); }
  }

  return (
    <form className="stack" onSubmit={(e) => void decide(true, e)} noValidate aria-label={`Decide the skip request for ${line.name}`}>
      <Textarea label="Your note to the firm" required value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} error={error} />
      <Alert>{alert}</Alert>
      <div className="row">
        <Button variant="primary" busy={busy === "yes"} busyLabel="Saving…" disabled={!!busy} onClick={() => void decide(true)}>Agree to skip</Button>
        <Button busy={busy === "no"} busyLabel="Saving…" disabled={!!busy} onClick={() => void decide(false)}>Refuse</Button>
      </div>
      <StatusLine>{done}</StatusLine>
    </form>
  );
}

function LineBody({ applicationId, line }: { applicationId: string; line: StaffLine }) {
  const skip = line.skipRequest;
  return (
    <>
      {line.lockedReason ? (
        <p className="small lock-note"><Lock /> {line.lockedReason}</p>
      ) : (
        <>
          {line.files.length > 0 ? (
            <ul className="file-list" aria-label={`Files for ${line.name}`}>
              {line.files.map((f) => (
                <li key={f.sha256} className="file-row">
                  <FileLink file={f} context={{ kind: "application_line", id: applicationId, lineKey: line.mergedKey }} />
                </li>
              ))}
            </ul>
          ) : null}
          {line.text ? <blockquote className="quote">{line.text}</blockquote> : null}
          {line.declaration ? <p className="small">Accepted by {line.declaration.byName} on {formatDateTime(line.declaration.at)}.</p> : null}
        </>
      )}
      {skip ? (
        <div className="stack">
          <p className="small"><b>Skip request</b> from the firm, {formatDateTime(skip.requestedAt)}: <q>{skip.reason}</q></p>
          {skip.decision ? (
            <p className="small">
              {skip.decision.accepted ? `Skip agreed by ${skip.decision.byName}` : `Skip refused by ${skip.decision.byName}`}: {skip.decision.note}
              {!skip.decision.accepted && line.reopened ? " The line is open again for the firm." : ""}
            </p>
          ) : line.canDecideSkip ? (
            <SkipDecision applicationId={applicationId} line={line} />
          ) : (
            <p className="small muted">Waiting for the facility&apos;s decision.</p>
          )}
        </div>
      ) : null}
    </>
  );
}

function Line({ applicationId, line, open }: { applicationId: string; line: StaffLine; open: boolean }) {
  const s = STATUS_WORDS[line.status];
  return (
    <li className="cl-line" id={`line-${line.mergedKey.replace(/[^A-Za-z0-9_-]/g, "-")}`}>
      <div className="row cl-line-head">
        <b>{line.name}</b>
        <Tag tone={line.requirement === "required" ? "a" : "s"}>{REQUIREMENT_EDITOR_LABELS[line.requirement]}</Tag>
        {open ? <Tag tone={s.tone}>{s.label}</Tag> : null}
        <span className="source-tag">{line.sourceTag}</span>
      </div>
      <p className="reason">{line.reason}</p>
      <p className="small muted">
        {TYPE_LABELS[line.type]}
        {line.type === "declaration" && line.declarationText ? <>: <q>{line.declarationText}</q></> : null}
        {line.undecided ? " · Depends on an answer the firm has not given." : ""}
      </p>
      {open ? <LineBody applicationId={applicationId} line={line} /> : null}
    </li>
  );
}

export default function StaffChecklist({ applicationId, stages, notApplicable }: {
  applicationId: string; stages: StaffStage[]; notApplicable: { mergedKey: string; name: string }[];
}) {
  const shown = stages.filter((s) => s.lines.length > 0 || !s.opened);
  return (
    <Panel title="Checklist" meta="Fixed when the firm submitted">
      <div className="pb stack cl-view">
        {shown.length === 0 ? <p className="muted">This checklist has no lines.</p> : null}
        {shown.map((s) => (
          <section key={s.stage} className="stage-group" aria-label={s.label}>
            <h3>{s.label}{!s.opened ? <> <Tag tone="s">Not open yet</Tag></> : null}</h3>
            {s.opensNote ? <p className="small muted cl-stage-note">{s.opensNote}</p> : null}
            {s.lines.length === 0 ? (
              <p className="small muted">Nothing is asked at this point for this application.</p>
            ) : (
              <ul className="cl-lines">
                {s.lines.map((l) => <Line key={l.mergedKey} applicationId={applicationId} line={l} open={s.opened} />)}
              </ul>
            )}
          </section>
        ))}
        {notApplicable.length > 0 ? (
          <Disclosure summary={`${notApplicable.length} ${notApplicable.length === 1 ? "line in this checklist does" : "lines in this checklist do"} not apply to this application. Show ${notApplicable.length === 1 ? "it" : "them"}.`}>
            <ul className="plain-list">{notApplicable.map((l) => <li key={l.mergedKey}>{l.name}</li>)}</ul>
          </Disclosure>
        ) : null}
      </div>
    </Panel>
  );
}
