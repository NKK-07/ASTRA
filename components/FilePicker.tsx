"use client";
// Choose, fingerprint and store files (docs/plan.md 6.4, T-087, M2-02).
// - The "This file is unclassified" tick comes first in tab order and must be ticked before files are accepted.
// - Each file shows its own progress: "Fingerprinting… n%", then "Saving…". A file that fails shows its reason and
//   does not stop the others.
// - Accepted files are handed to the parent as plain JSON (FileInput); the bytes are already stored in this browser by
//   fingerprint. The command that receives the list records who declared each file unclassified and when.
import { useRef, useState, type ReactNode } from "react";
import { hashFile, storeFile } from "@/lib/client/files";
import type { FileInput } from "@/lib/domain/files";
import { MAX_FILE_BYTES } from "@/lib/core/filePolicy";
import { formatSize } from "@/lib/client/format";
import FileButton from "./FileButton";
import FileLink from "./FileLink";
import { Button, Checkbox } from "./ui";

export interface FilePickerProps {
  value: FileInput[];
  onChange: (next: FileInput[]) => void;
  label?: string;
  hint?: string;
  accept?: string;
  multiple?: boolean;
  /** Most files the list may hold. */
  max?: number;
  /** Shown under the picker, for example "Add at least one file." */
  error?: string | null;
  /** Extra controls for each accepted file, for example a "What is this?" select. */
  renderRow?: (file: FileInput, index: number) => ReactNode;
  disabled?: boolean;
}

interface Row { key: number; name: string; phase: "fingerprinting" | "saving" | "failed"; percent: number; message?: string }

export default function FilePicker({
  value, onChange, label = "Choose files", hint, accept, multiple = true, max, error, renderRow, disabled = false
}: FilePickerProps) {
  const [unclassified, setUnclassified] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [working, setWorking] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const nextKey = useRef(1);

  const patch = (key: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const drop = (key: number) => setRows((rs) => rs.filter((r) => r.key !== key));

  async function addOne(file: File, key: number) {
    try {
      if (max !== undefined && valueRef.current.length >= max) throw new Error(`Add at most ${max} ${max === 1 ? "file" : "files"}.`);
      const hashed = await hashFile(file, { onProgress: (percent) => patch(key, { percent }) });
      if (valueRef.current.some((f) => f.sha256 === hashed.ref.sha256)) throw new Error(`${file.name} is already in the list.`);
      patch(key, { phase: "saving", percent: 100 });
      const ref = await storeFile(hashed);
      const next = [...valueRef.current, { ...ref, unclassified: true }];
      valueRef.current = next;
      onChange(next);
      drop(key);
    } catch (e) {
      patch(key, { phase: "failed", message: (e as Error)?.message || "This file could not be added." });
    }
  }

  async function onFiles(files: File[]) {
    if (!unclassified || working) return;
    setUnclassified(false); // every upload needs its own tick
    const batch = files.map((f) => ({ f, key: nextKey.current++ }));
    setRows((rs) => [...rs, ...batch.map(({ f, key }) => ({ key, name: f.name, phase: "fingerprinting" as const, percent: 0 }))]);
    setWorking(true);
    try {
      for (const { f, key } of batch) await addOne(f, key);
    } finally {
      setWorking(false);
    }
  }

  const inFlight = rows.filter((r) => r.phase !== "failed");
  const failed = rows.filter((r) => r.phase === "failed");

  return (
    <div className="file-picker stack">
      <Checkbox
        label="This file is unclassified" checked={unclassified} disabled={disabled || working}
        onChange={(e) => setUnclassified(e.target.checked)}
        hint="Do not upload classified material. Tick this for every upload."
      />
      <FileButton
        label={label} accept={accept} multiple={multiple} disabled={disabled || !unclassified} busy={working} busyLabel="Working…"
        hint={unclassified ? (hint ?? `Up to ${formatSize(MAX_FILE_BYTES)} per file.`) : "Tick the box above first, then choose files."}
        onFiles={onFiles}
      />

      {inFlight.length > 0 ? (
        <ul className="file-list" role="status" aria-live="polite">
          {inFlight.map((r) => (
            <li key={r.key} className="file-row">
              <span className="file-name">{r.name}</span>{" "}
              <span className="small muted">{r.phase === "fingerprinting" ? `Fingerprinting… ${r.percent}%` : "Saving…"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {failed.length > 0 ? (
        <ul className="file-list">
          {failed.map((r) => (
            <li key={r.key} className="file-row" role="alert">
              <span className="file-name">{r.name}</span> <span className="small red">{r.message}</span>{" "}
              <Button variant="ghost" onClick={() => drop(r.key)} aria-label={`Dismiss the message about ${r.name}`}>Dismiss</Button>
            </li>
          ))}
        </ul>
      ) : null}

      {value.length > 0 ? (
        <ul className="file-list" aria-label="Files added">
          {value.map((f, i) => (
            <li key={f.sha256} className="file-row">
              <FileLink file={f} />
              {renderRow ? <div className="file-extra">{renderRow(f, i)}</div> : null}
              <Button variant="ghost" onClick={() => onChange(value.filter((x) => x.sha256 !== f.sha256))} disabled={disabled || working} aria-label={`Remove ${f.name}`}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </div>
  );
}
