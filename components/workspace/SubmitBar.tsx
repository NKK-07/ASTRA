"use client";
// The sticky bar at the bottom of a draft (docs/plan.md 6.5, M3-07): what is still needed, each item a link that moves focus to
// that line or question, and the Submit button. The button is off while anything is missing or the firm is not verified yet.
import { useState } from "react";
import { dispatch } from "@/lib/client/store";
import type { BlockerLink } from "@/lib/domain/views/workspace";
import { Alert, Button, StatusLine } from "../ui";

/** Moves focus to a line's heading or a question's first choice, and brings it into view. */
export function focusTarget(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  const target = el.matches("input,select,textarea,button,[tabindex]") ? el : el.querySelector<HTMLElement>("input,select,textarea,button") ?? el;
  target.focus();
  target.scrollIntoView({ block: "center" });
}

export interface SubmitBarProps {
  applicationId: string;
  facilityName: string;
  blockers: BlockerLink[];
  firmVerified: boolean;
  onSubmitted: (message: string) => void;
}

export default function SubmitBar({ applicationId, facilityName, blockers, firmVerified, onSubmitted }: SubmitBarProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy || blockers.length > 0 || !firmVerified) return;
    setBusy(true); setError("");
    try {
      await dispatch("submitApplication", { applicationId });
      onSubmitted(`Submitted. ${facilityName} can see your application now. The checklist is fixed as it was today.`);
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Nothing was submitted.");
      setBusy(false);
    }
  }

  return (
    <div className="ws-submit" role="region" aria-label="Submit your application">
      <div className="ws-submit-text">
        {blockers.length > 0 ? (
          <p>
            <b>{blockers.length} {blockers.length === 1 ? "item" : "items"} still needed:</b>{" "}
            {blockers.map((b, i) => (
              <span key={b.key}>
                {i > 0 ? ", " : ""}
                <button type="button" className="linklike" onClick={() => focusTarget(b.target.id)}>{b.label}</button>
              </span>
            ))}
          </p>
        ) : (
          <p><b>Everything needed is done.</b> Submitting sends it to {facilityName} and fixes the checklist version.</p>
        )}
        {!firmVerified ? <p className="small">Your firm is awaiting verification. You can fill in this draft now and submit once it is verified.</p> : null}
        <Alert>{error}</Alert>
        <StatusLine>{busy ? "Submitting…" : ""}</StatusLine>
      </div>
      <Button variant="primary" onClick={submit} busy={busy} busyLabel="Submitting…" disabled={blockers.length > 0 || !firmVerified}>Submit</Button>
    </div>
  );
}
