"use client";
// "Ask for a document" (docs/plan.md 3.5, M3-10): what, why, due date, response type, required, and who can see the reply,
// with a live "What the firm will see" preview and the sentence that says who can read the reply.
import { useMemo, useState, type FormEvent } from "react";
import { formatDate, formatDue } from "@/lib/client/format";
import { dispatch } from "@/lib/client/store";
import { isISODate } from "@/lib/core/dates";
import type { FacilityRole } from "@/lib/domain/types";
import type { StaffApplicationView } from "@/lib/domain/views/staffApplication";
import { Alert, Button, Checkbox, Input, RadioGroup, StatusLine, Textarea, useFocusFirstInvalid } from "../ui";

/** The sentence under the roles field and in the preview. "Only Safety officer and the facility owner can see your reply." */
export function visibilitySentence(labels: string[]): string {
  return labels.length === 0
    ? "Everyone who reviews applications at this facility can see your reply."
    : `Only ${labels.join(", ")} and the facility owner can see your reply.`;
}

export default function RaiseRequestForm({ applicationId, today, viewer, roles, onSent, onCancel }: {
  applicationId: string; today: string; viewer: StaffApplicationView["viewer"]; roles: StaffApplicationView["requestRoles"];
  onSent: (message: string) => void; onCancel: () => void;
}) {
  const [what, setWhat] = useState("");
  const [why, setWhy] = useState("");
  const [due, setDue] = useState("");
  const [responseType, setResponseType] = useState<"file" | "text">("file");
  const [required, setRequired] = useState(true);
  const [chosen, setChosen] = useState<FacilityRole[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useFocusFirstInvalid(errors);

  const sentence = useMemo(() => visibilitySentence(roles.filter((r) => chosen.includes(r.role)).map((r) => r.label)), [roles, chosen]);
  const toggle = (r: FacilityRole, on: boolean) => setChosen(on ? [...chosen, r] : chosen.filter((x) => x !== r));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setAlert("");
    const errs: Record<string, string> = {};
    if (!what.trim()) errs.what = "Say what you are asking for.";
    if (!why.trim()) errs.why = "Say why you need it.";
    if (!due) errs.due = "Choose a due date.";
    else if (!isISODate(due)) errs.due = "Enter a date.";
    else if (due < today) errs.due = "The due date must be today or later.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await dispatch("raiseRequest", {
        applicationId, what: what.trim(), why: why.trim(), dueDate: due, responseType, required, visibleToRoles: chosen
      });
      onSent(`Asked the firm for “${what.trim()}”${r?.requestId ? ` (${r.requestId})` : ""}. It shows in their workspace now.`);
    } catch (err) {
      setAlert((err as Error).message || "Something went wrong. Nothing was saved.");
    } finally { setBusy(false); }
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate aria-label="Ask for a document">
      <Input label="What do you need?" required value={what} maxLength={120} onChange={(e) => setWhat(e.target.value)} error={errors.what}
        placeholder="e.g. Safety data sheet for the propellant" />
      <Textarea label="Why do you need it?" required value={why} maxLength={500} onChange={(e) => setWhy(e.target.value)} error={errors.why}
        hint="The firm reads this next to the request." />
      <Input label="Due date" required type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} error={errors.due}
        hint="Today or later. A request past its date shows as overdue; nothing else happens automatically." />
      <RadioGroup legend="How should the firm answer?" required value={responseType} onChange={(v) => setResponseType(v as "file" | "text")}
        options={[{ value: "file", label: "With a file" }, { value: "text", label: "With a written answer" }]} />
      <Checkbox label="Required before you approve" checked={required} onChange={(e) => setRequired(e.target.checked)}
        hint="While a required request is open, approving the application needs a reason." />
      <fieldset className="field">
        <legend>Who can see the reply <span className="req">(optional)</span></legend>
        <p className="hint">Choose roles to limit who can open the firm&apos;s reply. Choose none to let every reviewing role see it.</p>
        {roles.map((r) => (
          <Checkbox key={r.role} label={r.label} checked={chosen.includes(r.role)} onChange={(e) => toggle(r.role, e.target.checked)} />
        ))}
        <p className="small">{sentence}</p>
      </fieldset>

      <section className="panel pb" aria-label="What the firm will see">
        <h3 className="small-title">What the firm will see</h3>
        <p><b>{what.trim() || "What you need"}</b></p>
        <p className="small muted">
          Asked by {viewer.name}{viewer.roleLabels.length ? ` (${viewer.roleLabels.join(", ")})` : ""} on {formatDate(today)}
          {due && isISODate(due) ? ` · ${formatDue(due, today)}` : ""} · {required ? "Required" : "If you can"} · {sentence}
        </p>
        <blockquote className="quote">{why.trim() || "Why you need it"}</blockquote>
        <p className="small muted">{responseType === "file" ? "The firm answers with a file." : "The firm answers in writing."}</p>
      </section>

      <Alert>{alert}</Alert>
      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Sending…">Ask the firm</Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
      <StatusLine>{busy ? "Sending…" : ""}</StatusLine>
    </form>
  );
}
