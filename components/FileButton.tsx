"use client";
// Keyboard-accessible file choosing (docs/plan.md 6.4): a real <button> that opens the picker, a visually hidden but
// present (not display:none) labelled <input type="file">, and a drop zone as an enhancement only. This is the low-level
// control; the full upload row with the unclassified tick and per-file progress (FilePicker, M2-02) builds on it.
import { useId, useRef, useState } from "react";
import { Button } from "./ui";

export interface FileButtonProps {
  /** Text of the button, for example "Choose file" or "Choose a backup file". */
  label?: string;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  /** Short hint shown next to the button, for example "PDF, image or text, up to 25 MB". */
  hint?: string;
  onFiles: (files: File[]) => void;
}

export default function FileButton({ label = "Choose file", accept, multiple = false, disabled = false, busy = false, busyLabel, hint, onFiles }: FileButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [over, setOver] = useState(false);
  const inactive = disabled || busy;

  return (
    <div
      className={`drop${over ? " over" : ""}`}
      onDragOver={(e) => { if (inactive) return; e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (inactive) return;
        const files = Array.from(e.dataTransfer.files);
        if (files.length) onFiles(multiple ? files : files.slice(0, 1));
      }}
    >
      <div className="picker-row">
        <Button onClick={() => inputRef.current?.click()} disabled={disabled} busy={busy} busyLabel={busyLabel} aria-describedby={hint ? hintId : undefined}>
          {label}
        </Button>
        <span className="small muted">or drop {multiple ? "files" : "a file"} here</span>
      </div>
      {hint ? <p className="hint" id={hintId}>{hint}</p> : null}
      <input
        ref={inputRef} type="file" className="visually-hidden" tabIndex={-1} aria-label={label}
        accept={accept} multiple={multiple} disabled={inactive}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = ""; // choosing the same file twice must still fire
          if (files.length) onFiles(files);
        }}
      />
    </div>
  );
}
