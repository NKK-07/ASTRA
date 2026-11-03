"use client";
// Confirmation before a consequential action (docs/plan.md 6.3). A native <dialog> opened with showModal():
// the browser traps focus inside and the rest of the page becomes inert. Esc cancels, focus starts on the heading
// and returns to whatever opened the dialog.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./ui";

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  /** Shown on the confirm button while `busy`, for example "Publishing…". */
  busyLabel?: string;
  busy?: boolean;
  /** Keeps the confirm button disabled until, for example, a required reason is filled in. */
  confirmDisabled?: boolean;
  danger?: boolean;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({ open, title, children, confirmLabel, busyLabel, busy = false, confirmDisabled = false, danger = false, cancelLabel = "Cancel", onConfirm, onCancel }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
      headingRef.current?.focus();
    } else if (!open && dlg.open) {
      dlg.close();
      returnTo.current?.focus();
      returnTo.current = null;
    }
  }, [open]);

  useEffect(() => () => { if (ref.current?.open) ref.current.close(); }, []);

  return (
    <dialog
      ref={ref} className="confirm" aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }} // Esc
    >
      <div className="confirm-body">
        <h2 id={titleId} ref={headingRef} tabIndex={-1}>{title}</h2>
        {children ? <div className="stack">{children}</div> : null}
        <div className="row confirm-actions">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} busy={busy} busyLabel={busyLabel} disabled={confirmDisabled}>{confirmLabel}</Button>
        </div>
      </div>
    </dialog>
  );
}
