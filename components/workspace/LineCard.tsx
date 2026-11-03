"use client";
// One checklist line in the firm's workspace (docs/plan.md 6.5 section 4, M3-07): name, requirement, where it comes from,
// why it applies, the form to download, and the control that answers it (files, a written answer, a declaration, proof of
// payment), plus the "Ask to skip this" flow with its three states. Lines are list rows, never table rows (works at 360 px).
import { useMemo, useState } from "react";
import { formatDate, formatDateTime } from "@/lib/client/format";
import { dispatch } from "@/lib/client/store";
import { REQUIREMENT_FIRM_LABELS, TYPE_LABELS, type MergedLine } from "@/lib/core/checklist";
import type { AttachInput } from "@/lib/domain/commands/application";
import { roleLabel } from "@/lib/domain/roles";
import type { LineState } from "@/lib/domain/views/application";
import { ASK_TO_SKIP_LABEL, expiredNote, lineDomId, lineStatusTag, overrideNote, takesFiles, type AttachableDoc } from "@/lib/domain/views/workspace";
import AttachDialog from "../AttachDialog";
import { sourceTag } from "../ChecklistView";
import FileLink from "../FileLink";
import { Alert, Button, Checkbox, StatusLine, Tag, Textarea } from "../ui";

export const MAX_ANSWER = 2000;
export const MAX_WAIVER_REASON = 300;

export interface LineCardProps {
  applicationId: string;
  state: LineState;
  /** The application is still a draft: attached files can be removed. */
  draft: boolean;
  /** The firm may still change this line's response. */
  editable: boolean;
  today: string;
  docsFor: (line: MergedLine) => AttachableDoc[];
  customRoles: { key: string; label: string }[];
}

type Busy = "" | "text" | "declaration" | "remove" | "waiver";

export default function LineCard({ applicationId, state, draft, editable, today, docsFor, customRoles }: LineCardProps) {
  const { line, response } = state;
  const tag = lineStatusTag(state, line.effectiveRequirement);
  const override = overrideNote(line);
  const waiver = response?.waiver;
  const canAskToSkip = editable && line.effectiveRequirement === "waivable" && state.status === "missing" && !waiver;

  const [busy, setBusy] = useState<Busy>("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [text, setText] = useState(response?.text ?? "");
  const [attachOpen, setAttachOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");
  const docs = useMemo(() => (attachOpen ? docsFor(line) : []), [attachOpen, docsFor, line]);

  async function run(kind: Exclude<Busy, "">, work: () => Promise<void>, done: string) {
    if (busy) return;
    setBusy(kind); setError(""); setMessage("");
    try { await work(); setMessage(done); } catch (e) { setError((e as Error).message || "Something went wrong. Nothing was saved."); } finally { setBusy(""); }
  }

  const respond = (extra: { text?: string; declaration?: boolean; removeFiles?: string[] }) =>
    dispatch("respondToLine", { applicationId, mergedKey: line.mergedKey, ...extra });

  async function attach(items: AttachInput[]) {
    await dispatch("respondToLine", { applicationId, mergedKey: line.mergedKey, addFiles: items });
    setAttachOpen(false);
    setError("");
    setMessage(items.length === 1 ? "Attached 1 file." : `Attached ${items.length} files.`);
  }

  async function sendWaiver() {
    if (!reason.trim()) { setReasonError("Say why you cannot provide this."); return; }
    setReasonError("");
    await run("waiver", async () => { await dispatch("requestWaiver", { applicationId, mergedKey: line.mergedKey, reason }); setAsking(false); setReason(""); },
      "Skip request sent. Waiting for the facility's decision.");
  }

  const restricted = line.visibleToRoles.length > 0
    ? `Only ${line.visibleToRoles.map((r) => roleLabel(r, customRoles)).join(", ")} and the facility owner can open your answer.` : null;
  const files = response?.files ?? [];

  return (
    <li className="ws-line">
      <div className="ws-line-head">
        <h4 id={lineDomId(line.mergedKey)} className="ws-line-name" tabIndex={-1}>{line.name}</h4>
        <Tag tone={tag.tone}>{tag.label}</Tag>
        <Tag tone={line.effectiveRequirement === "required" ? "a" : "s"}>{REQUIREMENT_FIRM_LABELS[line.effectiveRequirement]}</Tag>
        <span className="source-tag">{sourceTag(line)}</span>
      </div>
      <p className="small cl-why">{state.reason}</p>
      {override ? <p className="small muted">{override}.</p> : null}
      <p className="reason">{line.reason}</p>
      <p className="small muted">{TYPE_LABELS[line.type]}</p>
      {line.templateFile ? <p className="small">Form to download: <FileLink file={line.templateFile} /></p> : null}
      {restricted ? <p className="small muted">{restricted}</p> : null}

      {line.type === "declaration" ? (
        <div className="ws-control stack">
          {line.declarationText ? <blockquote className="quote">{line.declarationText}</blockquote> : null}
          {editable ? (
            <Checkbox label="I accept this declaration" checked={!!response?.declaration} disabled={!!busy}
              onChange={(e) => run("declaration", () => respond({ declaration: e.target.checked }), e.target.checked ? "Accepted." : "Acceptance withdrawn.")} />
          ) : null}
          {response?.declaration ? <p className="small">Accepted by {response.declaration.by.name} on {formatDateTime(response.declaration.at)}.</p> : !editable ? <p className="small muted">Not accepted.</p> : null}
        </div>
      ) : null}

      {line.type === "text" ? (
        <div className="ws-control stack">
          {editable ? (
            <>
              <Textarea label="Your answer" required={line.effectiveRequirement !== "optional"} value={text} maxLength={MAX_ANSWER} onChange={(e) => setText(e.target.value)} />
              <div className="row">
                <Button variant="primary" busy={busy === "text"} busyLabel="Saving…" disabled={text === (response?.text ?? "")}
                  onClick={() => run("text", () => respond({ text }), text.trim() ? "Saved." : "Answer cleared.")}>Save answer</Button>
              </div>
            </>
          ) : response?.text ? <blockquote className="quote">{response.text}</blockquote> : <p className="small muted">Nothing was written.</p>}
        </div>
      ) : null}

      {takesFiles(line.type) ? (
        <div className="ws-control stack">
          {files.length > 0 ? (
            <ul className="file-list" aria-label={`Files for ${line.name}`}>
              {files.map((att) => {
                const expired = expiredNote(att, today);
                return (
                  <li key={att.file.sha256} className="file-row">
                    <div className="file-extra">
                      <FileLink file={att.file} />
                      <span className="small muted block">{att.docMeta ? `From your documents: ${att.docMeta.title}` : "Added for this line"}</span>
                      {expired ? <span className="small block red">Expired on {formatDate(expired.expiryDate)}. The facility may ask for a current copy.</span> : null}
                    </div>
                    {draft && editable ? (
                      <Button variant="ghost" busy={busy === "remove"} busyLabel="Removing…" aria-label={`Remove ${att.file.name}`}
                        onClick={() => run("remove", () => respond({ removeFiles: [att.file.sha256] }), "Removed.")}>Remove</Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : !editable ? <p className="small muted">No file was attached.</p> : null}
          {editable ? (
            <div className="row">
              <Button variant={files.length ? "default" : "primary"} onClick={() => { setError(""); setMessage(""); setAttachOpen(true); }} aria-haspopup="dialog">
                {files.length ? "Attach another file" : line.type === "payment" ? "Attach proof of payment" : "Attach a file"}
              </Button>
            </div>
          ) : null}
          <AttachDialog open={attachOpen} lineName={line.name} docs={docs} onAttach={attach} onCancel={() => setAttachOpen(false)} />
        </div>
      ) : null}

      {waiver ? (
        <div className="ws-waiver small" data-state={waiver.decision ? (waiver.decision.accepted ? "agreed" : "refused") : "waiting"}>
          {!waiver.decision ? (
            <p><b>Waiting for the facility&apos;s decision.</b> You asked to skip this: <q>{waiver.reason}</q></p>
          ) : waiver.decision.accepted ? (
            <p><b>Skip agreed by {waiver.decision.by.name}:</b> {waiver.decision.note}</p>
          ) : (
            <p><b>Skip refused by {waiver.decision.by.name}:</b> {waiver.decision.note}. Please provide it.</p>
          )}
        </div>
      ) : null}

      {canAskToSkip ? (
        asking ? (
          <div className="ws-control stack">
            <Textarea label="Why can you not provide this?" required value={reason} maxLength={MAX_WAIVER_REASON} error={reasonError}
              hint="The facility reads this and decides." onChange={(e) => setReason(e.target.value)} />
            <div className="row">
              <Button variant="primary" busy={busy === "waiver"} busyLabel="Sending…" onClick={sendWaiver}>Send skip request</Button>
              <Button variant="ghost" disabled={busy === "waiver"} onClick={() => { setAsking(false); setReasonError(""); }}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="row"><Button variant="ghost" onClick={() => { setMessage(""); setError(""); setAsking(true); }}>{ASK_TO_SKIP_LABEL}</Button></div>
        )
      ) : null}

      {state.frozen && !state.reopened ? <p className="small muted">Sent with your application. It can no longer be changed.</p> : null}
      <Alert>{error}</Alert>
      <StatusLine>{busy ? "Saving…" : message}</StatusLine>
    </li>
  );
}
