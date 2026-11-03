"use client";
// A registration wizard frame (docs/plan.md 5.3, DES-17): "Step n of N" with the step names, the current step's form,
// Back (which keeps what was typed, because the page owns the data), the primary action, and Cancel.
// Nothing is saved until the last step's button is pressed; leaving after the first step asks first.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import ConfirmDialog from "./ConfirmDialog";
import { Alert, Button, StatusLine, useFocusFirstInvalid } from "./ui";

export interface WizardProps {
  /** Names of the steps in order, for example ["Account", "Details", "Evidence", "Check and register"]. */
  steps: string[];
  /** Zero-based index of the current step. */
  step: number;
  /** The current step's fields. */
  children: ReactNode;
  /** Field errors of the current step (a new object per failed attempt moves focus to the first invalid field). */
  errors?: object | null;
  /** Error shown above the buttons, for example a refusal from the command. */
  alert?: string;
  /** Called on Back. */
  onBack: () => void;
  /** Called on the primary button (Enter in a field does the same). The page validates and moves on. */
  onNext: () => void | Promise<void>;
  nextLabel: string;
  /** The label of the last step's button, named in "Nothing is saved until you press …". */
  finalLabel?: string;
  busy?: boolean;
  busyLabel?: string;
  /** Where Cancel goes. */
  leaveHref?: string;
  /** What the person is told they would lose. */
  leaveText?: string;
}

export default function Wizard({
  steps, step, children, errors, alert, onBack, onNext, nextLabel, finalLabel = "Register", busy = false, busyLabel, leaveHref = "/",
  leaveText = "Nothing has been saved yet. What you typed will be lost."
}: WizardProps) {
  const router = useRouter();
  const formRef = useFocusFirstInvalid(errors);
  const heading = useRef<HTMLHeadingElement>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const started = step > 0;

  // Moving between steps puts focus on the new step's heading, so a screen reader announces "Step 2 of 4".
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    heading.current?.focus();
  }, [step]);

  // The browser's own prompt for a reload, a closed tab or a typed address after the first step.
  useEffect(() => {
    if (!started || busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [started, busy]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!busy) void onNext();
  }

  return (
    <div className="wizard stack">
      <ol className="stepper" aria-label="Registration steps">
        {steps.map((name, i) => (
          <li key={name} aria-current={i === step ? "step" : undefined} className={i < step ? "done" : undefined}>
            <span className="mono small">{i + 1}</span> {name}
          </li>
        ))}
      </ol>
      <p className="small muted">Nothing is saved until you press “{finalLabel}” at the end.</p>
      <h2 className="section-title" ref={heading} tabIndex={-1}>Step {step + 1} of {steps.length}: {steps[step]}</h2>
      <form ref={formRef} className="stack" onSubmit={submit} noValidate>
        {children}
        <Alert>{alert}</Alert>
        <div className="row wizard-actions">
          {step > 0 ? <Button onClick={onBack} disabled={busy}>Back</Button> : null}
          <Button type="submit" variant="primary" busy={busy} busyLabel={busyLabel}>{nextLabel}</Button>
          {started ? <Button variant="ghost" onClick={() => setConfirmLeave(true)} disabled={busy}>Cancel</Button> : <Link href={leaveHref}>Cancel</Link>}
        </div>
        <StatusLine>{busy ? busyLabel : ""}</StatusLine>
      </form>
      <ConfirmDialog open={confirmLeave} title="Leave this registration?" confirmLabel="Leave" cancelLabel="Keep going" danger
        onConfirm={() => router.push(leaveHref)} onCancel={() => setConfirmLeave(false)}>
        <p>{leaveText}</p>
      </ConfirmDialog>
    </div>
  );
}

