"use client";
// A stored file as a line of text: its name (a button that opens it), size and a short fingerprint (docs/plan.md 6.3).
// Opening goes through openFile from this click handler, so the new tab is opened synchronously. With a `context` the
// logFileAccess command runs first: it checks the viewer may open the file and records the opening in the owning firm's
// access log. A restricted file shows a lock and who can open it, and no button.
import { useState } from "react";
import type { LogFileAccessInput } from "@/lib/domain/commands/access";
import type { FileRef } from "@/lib/domain/types";
import { formatSize, shortFingerprint } from "@/lib/client/format";
import { openFile, openFileLogged, type OpenResult } from "@/lib/client/files";
import { dispatch } from "@/lib/client/store";

export interface FileLinkProps {
  file: Pick<FileRef, "sha256" | "name" | "size" | "mime">;
  /** Which stored thing the file belongs to; when given, opening is checked and logged. */
  context?: LogFileAccessInput["context"];
  /** Role names that may open the file. When set, the file is locked and cannot be opened from here. */
  restrictedTo?: string[];
  className?: string;
}

function LockIcon() {
  return (
    <svg className="lock-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="10" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export default function FileLink({ file, context, restrictedTo, className = "" }: FileLinkProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "status" | "alert"; text: string } | null>(null);
  const locked = !!restrictedTo && restrictedTo.length > 0;

  function open() {
    if (busy || locked) return;
    setBusy(true);
    setNote(null);
    // Called synchronously from the click: openFile opens the tab before its first await.
    const run: Promise<OpenResult> = context ? openFileLogged(file, context, (i) => dispatch("logFileAccess", i)) : openFile(file);
    run.then(
      (r) => {
        if (r.status === "refused" || r.status === "missing") setNote({ tone: "alert", text: r.message ?? "This file could not be opened." });
        else if (r.message) setNote({ tone: "status", text: r.message });
      },
      (e) => setNote({ tone: "alert", text: (e as Error)?.message || "This file could not be opened." })
    ).finally(() => setBusy(false));
  }

  return (
    <span className={`file-link ${className}`}>
      {locked ? (
        <span className="file-name"><LockIcon /> {file.name}</span>
      ) : (
        <button type="button" className="linklike file-name" onClick={open} aria-busy={busy || undefined} disabled={busy}>
          {busy ? "Opening…" : file.name}
        </button>
      )}
      <span className="small muted file-meta"> {formatSize(file.size)} · fingerprint {shortFingerprint(file.sha256)}</span>
      {locked ? <span className="small lock-note"> Only {restrictedTo!.join(", ")} can open this.</span> : null}
      {note ? <span className="small block" role={note.tone === "alert" ? "alert" : "status"}>{note.text}</span> : null}
    </span>
  );
}
