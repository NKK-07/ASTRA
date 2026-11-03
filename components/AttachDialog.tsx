"use client";
// Attach files to a checklist line (docs/plan.md M3-07): documents already on the firm's profile (with type, title, number
// and status; the likely types first; an expired one is allowed with a note) and new files from the FilePicker. The dialog
// hands the chosen items to `onAttach`; if that throws, the message shows inside the dialog and nothing is closed.
import { useEffect, useState } from "react";
import type { AttachInput } from "@/lib/domain/commands/application";
import type { FileInput } from "@/lib/domain/files";
import { formatDate } from "@/lib/client/format";
import type { AttachableDoc } from "@/lib/domain/views/workspace";
import ConfirmDialog from "./ConfirmDialog";
import FilePicker from "./FilePicker";
import StatusTag from "./StatusTag";
import { Alert, Checkbox } from "./ui";

export interface AttachDialogProps {
  open: boolean;
  /** The line's name, for the heading. */
  lineName: string;
  docs: AttachableDoc[];
  /** One file only (a replacement or a single-file answer). */
  single?: boolean;
  onAttach: (items: AttachInput[]) => Promise<void>;
  onCancel: () => void;
}

export default function AttachDialog({ open, lineName, docs, single = false, onAttach, onCancel }: AttachDialogProps) {
  const [picked, setPicked] = useState<string[]>([]);
  const [files, setFiles] = useState<FileInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { if (open) { setPicked([]); setFiles([]); setError(""); setBusy(false); } }, [open]);

  const count = picked.length + files.length;
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? (single ? [id] : [...p, id]) : p.filter((x) => x !== id)));

  async function confirm() {
    if (busy || count === 0) return;
    setBusy(true); setError("");
    try {
      await onAttach([...picked.map((fromDocId): AttachInput => ({ fromDocId })), ...files.map((file): AttachInput => ({ file }))]);
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Nothing was attached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog open={open} title={`Attach to “${lineName}”`} confirmLabel={count > 1 ? `Attach ${count} files` : "Attach"} busyLabel="Attaching…"
      busy={busy} confirmDisabled={count === 0} onConfirm={confirm} onCancel={() => { if (!busy) onCancel(); }}>
      {docs.length > 0 ? (
        <fieldset className="field attach-docs">
          <legend>From your documents <span className="req">(optional)</span></legend>
          {docs.map((d) => {
            const taken = picked.includes(d.id);
            return (
              <div key={d.id} className="attach-doc">
                <Checkbox
                  label={<><b>{d.title}</b>{d.likely ? <span className="small muted"> · Likely match</span> : null}</>}
                  checked={taken || d.attached} disabled={d.attached || busy || (single && picked.length > 0 && !taken)}
                  onChange={(e) => toggle(d.id, e.target.checked)}
                  hint={
                    <>
                      {d.typeLabel}{d.number ? ` · ${d.number}` : ""}{d.issuer ? ` · ${d.issuer}` : ""}{" "}
                      <StatusTag subject={{ kind: "document", status: d.status, days: d.days !== null && d.days >= 0 ? d.days : undefined }} />
                      {d.attached ? <span className="attach-note"> Already attached to this line.</span> : null}
                      {d.status === "expired" && d.expiryDate ? <span className="attach-note">Expired on {formatDate(d.expiryDate)}. The facility may ask for a current copy.</span> : null}
                    </>
                  } />
              </div>
            );
          })}
        </fieldset>
      ) : (
        <p className="small muted">You have no documents on your profile yet. Add one on the Documents page, or choose a file below.</p>
      )}
      <FilePicker label="Choose a new file" multiple={!single} max={single ? 1 : undefined} value={files} onChange={setFiles} disabled={busy}
        hint="The file is stored in this browser and attached to this line only." />
      <Alert>{error}</Alert>
    </ConfirmDialog>
  );
}
