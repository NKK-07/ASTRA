"use client";
// One document request as a thread (docs/plan.md 3.5, M3-08, M3-10).
// Firm: header, the "why" as a quote, messages oldest first with a sent-back reason highlighted, an overdue tag, and an inline
// reply that matches the response type (files or text). Facility staff: the same thread with reopen, skip with a reason, and
// withdraw (the raiser only). What each person may do comes from requestThreadView; the commands check again.
import { useMemo, useState, type FormEvent } from "react";
import { istDate } from "@/lib/core/dates";
import { formatDate, formatDateTime, formatDue } from "@/lib/client/format";
import { dispatch, useApp } from "@/lib/client/store";
import type { FileInput } from "@/lib/domain/files";
import { requestThreadView, type RequestThreadView, type ThreadMessage } from "@/lib/domain/views/requestThread";
import ConfirmDialog from "./ConfirmDialog";
import FileLink from "./FileLink";
import FilePicker from "./FilePicker";
import { statusInfo } from "./StatusTag";
import { Alert, Banner, Button, StatusLine, Tag, Textarea, useFocusFirstInvalid } from "./ui";

export interface RequestThreadProps { applicationId: string; requestId: string; viewer: "firm" | "staff" }

type StaffMode = "reopen" | "waive" | null;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function dueText(t: RequestThreadView, today: string): string {
  if (t.status !== "open") return `Due ${formatDate(t.dueDate)}`;
  return t.overdue ? `Due ${formatDate(t.dueDate)}` : formatDue(t.dueDate, today);
}

export function RequestThread({ applicationId, requestId, viewer }: RequestThreadProps) {
  const db = useApp((s) => s.db);
  const session = useApp((s) => s.session);
  const today = istDate(new Date().toISOString());
  const t = useMemo(() => (db ? requestThreadView(db, session, applicationId, requestId, today) : null), [db, session, applicationId, requestId, today]);
  if (!t) return null;

  const status = statusInfo({ kind: "request", status: t.status }, viewer === "staff" ? "facility" : "firm");
  const roleText = t.raisedBy.roles ? ` (${t.raisedBy.roles})` : "";

  return (
    <article className="stack request-thread" aria-labelledby={`req-${t.id}-title`}>
      <header>
        <div className="row">
          <h3 id={`req-${t.id}-title`} className="small-title"><b>{t.what}</b></h3>
          <Tag tone={status.tone}>{status.label}</Tag>
          {t.overdue ? <Tag tone="r">Overdue by {plural(-t.dueInDays, "day", "days")}</Tag> : null}
        </div>
        <p className="small muted">
          Asked by {t.raisedBy.name}{roleText} on {formatDate(t.raisedAt)} · {dueText(t, today)} · {t.required ? "Required" : "If you can"} · {t.visibilitySentence}
        </p>
      </header>

      {t.why ? <blockquote className="quote">{t.why}</blockquote> : null}

      <ol className="file-list" aria-label="Messages, oldest first">
        {t.messages.map((m) => <li key={m.id}><Message message={m} requestId={t.id} /></li>)}
      </ol>

      {t.restrictedReason ? <p className="small muted">{t.restrictedReason}</p> : null}

      {viewer === "firm" && t.can.reply ? <ReplyForm thread={t} /> : null}
      {viewer === "staff" && (t.can.reopen || t.can.waive || t.can.withdraw) ? <StaffActions thread={t} /> : null}
    </article>
  );
}

function Message({ message: m, requestId }: { message: ThreadMessage; requestId: string }) {
  const who = (
    <span className="small muted">
      {m.by.name}{m.by.org ? `, ${m.by.org}` : ""}{m.by.roles ? ` (${m.by.roles})` : ""} · {formatDateTime(m.at)}
    </span>
  );
  const body = (
    <>
      {m.restricted ? <p className="small muted">The reply is restricted to some roles at this facility.</p> : null}
      {m.text ? <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</p> : null}
      {m.files.length > 0 ? (
        <ul className="file-list" aria-label={`Files in ${m.label.toLowerCase()} message`}>
          {m.files.map((f) => <li key={f.sha256} className="file-row"><FileLink file={f} context={{ kind: "document_request", id: requestId }} /></li>)}
        </ul>
      ) : null}
    </>
  );
  if (m.highlight) {
    return (
      <Banner tone="warn" title="Sent back" role="note">
        {who}
        {body}
      </Banner>
    );
  }
  return (
    <div>
      <p><b>{m.label}</b> {who}</p>
      {body}
    </div>
  );
}

// ---------- firm: inline reply ----------

function ReplyForm({ thread }: { thread: RequestThreadView }) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<FileInput[]>([]);
  const [error, setError] = useState<{ reply?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useFocusFirstInvalid(error);
  const isFile = thread.responseType === "file";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert("");
    if (isFile && files.length === 0) { setError({ reply: "Add at least one file." }); return; }
    if (!isFile && !text.trim()) { setError({ reply: "Write your reply." }); return; }
    setError({});
    setBusy(true);
    try {
      await dispatch("respondToRequest", isFile ? { requestId: thread.id, files: files.map((file) => ({ file })) } : { requestId: thread.id, text: text.trim() });
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
      setBusy(false);
    }
  }

  return (
    <form ref={ref} className="stack" onSubmit={submit} noValidate aria-label={`Reply to ${thread.what}`}>
      {isFile ? (
        <FilePicker value={files} onChange={setFiles} label="Choose files" error={error.reply} disabled={busy} />
      ) : (
        <Textarea label="Your reply" required value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} error={error.reply} />
      )}
      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Sending…">Send reply</Button>
      </div>
      <StatusLine>{busy ? "Sending…" : ""}</StatusLine>
    </form>
  );
}

// ---------- staff: reopen, skip, withdraw ----------

function StaffActions({ thread }: { thread: RequestThreadView }) {
  const [mode, setMode] = useState<StaffMode>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<{ text?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const ref = useFocusFirstInvalid(error);

  function pick(next: StaffMode) {
    setMode(mode === next ? null : next);
    setText(""); setError({}); setAlert("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !mode) return;
    setAlert("");
    if (!text.trim()) { setError({ text: mode === "reopen" ? "Say what the firm should fix or send again." : "Say why you are skipping this request." }); return; }
    setError({});
    setBusy(true);
    try {
      if (mode === "reopen") await dispatch("reopenRequest", { requestId: thread.id, text: text.trim() });
      else await dispatch("waiveRequest", { requestId: thread.id, reason: text.trim() });
      setMode(null); setText("");
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (busy) return;
    setAlert("");
    setBusy(true);
    try {
      await dispatch("withdrawRequest", { requestId: thread.id });
      setConfirmWithdraw(false);
    } catch (err) {
      setConfirmWithdraw(false);
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="row">
        {thread.can.reopen ? <Button onClick={() => pick("reopen")} aria-expanded={mode === "reopen"}>Reopen</Button> : null}
        {thread.can.waive ? <Button onClick={() => pick("waive")} aria-expanded={mode === "waive"}>Skip with reason</Button> : null}
        {thread.can.withdraw ? <Button variant="danger" onClick={() => setConfirmWithdraw(true)}>Withdraw</Button> : null}
      </div>

      {mode ? (
        <form ref={ref} className="stack" onSubmit={submit} noValidate aria-label={mode === "reopen" ? `Reopen ${thread.what}` : `Skip ${thread.what}`}>
          <Textarea
            label={mode === "reopen" ? "Why are you sending it back?" : "Why are you skipping it?"} required value={text} maxLength={500}
            onChange={(e) => setText(e.target.value)} error={error.text}
            hint={mode === "reopen" ? "The firm sees this and can reply again, for example: not readable, please resend." : "The firm sees this reason."}
          />
          <Alert>{alert}</Alert>
          <div className="row">
            <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{mode === "reopen" ? "Reopen request" : "Skip request"}</Button>
            <Button variant="ghost" onClick={() => pick(mode)} disabled={busy}>Cancel</Button>
          </div>
        </form>
      ) : <Alert>{alert}</Alert>}

      <ConfirmDialog
        open={confirmWithdraw} title="Withdraw this request?" confirmLabel="Withdraw request" busyLabel="Withdrawing…" busy={busy} danger
        onConfirm={withdraw} onCancel={() => setConfirmWithdraw(false)}
      >
        <p>The firm no longer needs to reply to “{thread.what}”. This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
