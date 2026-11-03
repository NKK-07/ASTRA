"use client";
// "Resubmit for verification" after a rejection (docs/plan.md 5.3): a short note on what changed, then the registration
// goes back to the admin queue with its whole history. Shown on the overview of a rejected firm or facility.
import { useState, type FormEvent } from "react";
import { dispatch } from "@/lib/client/store";
import { Alert, Button, Panel, StatusLine, Textarea, useFocusFirstInvalid } from "./ui";

export default function ResubmitForm() {
  const [note, setNote] = useState("");
  const [error, setError] = useState<{ note?: string }>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const ref = useFocusFirstInvalid(error);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert(""); setSent(false);
    if (!note.trim()) { setError({ note: "Say what you changed." }); return; }
    setError({});
    setBusy(true);
    try {
      await dispatch("resubmitRegistration", { note });
      setSent(true);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Resubmit for verification">
      <form ref={ref} className="pb stack" onSubmit={submit} noValidate>
        <Textarea label="What changed?" required value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} error={error.note}
          hint="A platform admin reads this next to the earlier rejection." />
        <Alert>{alert}</Alert>
        <div className="row">
          <Button type="submit" variant="primary" busy={busy} busyLabel="Sending…">Resubmit for verification</Button>
        </div>
        <StatusLine>{busy ? "Sending…" : sent ? "Resubmitted. A platform admin will look at it again." : ""}</StatusLine>
      </form>
    </Panel>
  );
}
