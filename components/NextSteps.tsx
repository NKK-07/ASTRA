"use client";
// An ordered list of set-up steps, not tiles (docs/plan.md 6.3). The first step not yet done carries the primary
// button; when every step is done the list collapses to "Set-up complete".
import type { ReactNode } from "react";
import { formatDate } from "@/lib/client/format";
import { ButtonLink, Panel } from "./ui";

export interface NextStep {
  key: string;
  title: ReactNode;
  description?: ReactNode;
  /** An optional step never blocks "Set-up complete" and is never the highlighted next step. */
  optional?: boolean;
  /** ISO date or date-time the step was completed, or null/undefined when it is not done. */
  doneOn?: string | null;
  action?: { label: string; href: string };
}

export default function NextSteps({ steps, title = "Next steps" }: { steps: NextStep[]; title?: ReactNode }) {
  const firstOpen = steps.findIndex((s) => !s.doneOn && !s.optional);
  if (steps.length > 0 && firstOpen === -1) {
    return (
      <Panel title={title}>
        <div className="pb"><p><b>Set-up complete</b></p></div>
      </Panel>
    );
  }
  return (
    <Panel title={title}>
      <ol className="next-steps">
        {steps.map((s, i) => {
          const done = !!s.doneOn;
          return (
            <li key={s.key} className={done ? "done" : i === firstOpen ? "current" : ""} aria-current={i === firstOpen ? "step" : undefined}>
              <span className="mark-box" aria-hidden="true">{done ? "✓" : i + 1}</span>
              <div className="x">
                <b>{s.title}</b>
                {done ? <span className="small muted"> Done {formatDate(s.doneOn!)}</span> : null}
                {s.description ? <p className="small muted">{s.description}</p> : null}
              </div>
              {!done && s.action ? <ButtonLink href={s.action.href} variant={i === firstOpen ? "primary" : "default"}>{s.action.label}</ButtonLink> : null}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
