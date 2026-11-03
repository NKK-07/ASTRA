"use client";
// A merged checklist as people read it (docs/plan.md M2-12, DES-22, DES-24): grouped by when each line is needed, every
// line tagged with where it came from, why it applies, and the lines that do not apply collected in a closed list.
//
//   mode "firm"        what a firm sees for the facts given: lines that apply (or depend on an unanswered input) by stage,
//                      “Applies because …” / “Applies only if …”, then “N lines do not apply. Show them.”
//   mode "definition"  every line, whatever the facts, with its condition in words: the print view and the read-only list.
import type { ReactNode } from "react";
import {
  applicabilityReason, groupByStage, REQUIREMENT_EDITOR_LABELS, REQUIREMENT_FIRM_LABELS, STAGE_LABELS, STAGE_ORDER, TYPE_LABELS,
  type LayerKind, type MergedLine, type Stage
} from "@/lib/core/checklist";
import { describeCondition, type ConditionFacts, type DescribeLabels } from "@/lib/core/condition";
import FileLink from "./FileLink";
import { Disclosure, Tag } from "./ui";

export interface ChecklistViewProps {
  lines: MergedLine[];
  facts: ConditionFacts;
  labels: DescribeLabels;
  mode?: "firm" | "definition";
  /** Layers whose lines are the draft being edited: their tag says “draft” instead of a version number. */
  draftKinds?: LayerKind[];
  /** Names a role key for “Only … can open it”. */
  roleLabel?: (role: string) => string;
  /** Shown when there is nothing to list at all. */
  empty?: ReactNode;
}

const STAGE_OPENS: Record<Stage, string> = {
  apply: "Needed when you apply.",
  after_approval: "Opens when the facility approves your application.",
  before_trial: "Opens when the facility approves your application, before the trial.",
  after_trial: "Opens after the trial."
};
const STAGE_OPENS_DEFINITION: Record<Stage, string> = {
  apply: "Needed when the firm applies.", after_approval: "Needed after the facility approves.", before_trial: "Needed before the trial.", after_trial: "Needed after the trial."
};

export function sourceTag(line: MergedLine, draftKinds: LayerKind[] = []): string {
  if (line.source === "request") return line.sourceLabel;
  return `${line.sourceLabel} ${draftKinds.includes(line.source) ? "draft" : `v${line.sourceVersion}`}`;
}

function whoCanOpen(line: MergedLine, roleLabel: (r: string) => string): string | null {
  if (line.visibleToRoles.length === 0) return null;
  return `Only ${line.visibleToRoles.map(roleLabel).join(", ")} and the facility owner can open the reply.`;
}

function LineItem({ line, facts, labels, mode, draftKinds, roleLabel, reasonText }: {
  line: MergedLine; facts: ConditionFacts; labels: DescribeLabels; mode: "firm" | "definition"; draftKinds: LayerKind[]; roleLabel: (r: string) => string; reasonText?: string;
}) {
  const requirementWords = mode === "firm" ? REQUIREMENT_FIRM_LABELS : REQUIREMENT_EDITOR_LABELS;
  const pending = mode === "firm" && line.applies === "unknown";
  const why = reasonText ?? (mode === "definition"
    ? line.condition.op === "always" ? "Needed for every application." : `Applies only if ${describeCondition(line.condition, labels)}.`
    : applicabilityReason(line, facts, labels));
  const restricted = whoCanOpen(line, roleLabel);
  return (
    <li className="cl-line">
      <div className="row cl-line-head">
        <b>{line.name}</b>
        <Tag tone={line.effectiveRequirement === "required" ? "a" : "s"}>{requirementWords[line.effectiveRequirement]}</Tag>
        {pending ? <Tag tone="i">Depends on your answer</Tag> : null}
        <span className="source-tag">{sourceTag(line, draftKinds)}</span>
      </div>
      <p className="small cl-why">{why}</p>
      {line.overriddenBy ? <p className="small muted">{line.overriddenBy}. It was made stricter than the platform default.</p> : null}
      <p className="reason">{line.reason}</p>
      <p className="small muted">{TYPE_LABELS[line.type]}{line.type === "declaration" && line.declarationText ? <>: <q>{line.declarationText}</q></> : null}</p>
      {line.templateFile ? <p className="small">Form to download: <FileLink file={line.templateFile} /></p> : null}
      {restricted ? <p className="small muted">{restricted}</p> : null}
    </li>
  );
}

export default function ChecklistView({ lines, facts, labels, mode = "firm", draftKinds = [], roleLabel = (r) => r, empty }: ChecklistViewProps) {
  if (lines.length === 0) return <div className="pb">{empty ?? <p className="muted">Nothing is needed from firms yet.</p>}</div>;

  const shown = mode === "firm" ? lines.filter((l) => l.applies !== false) : lines;
  const hidden = mode === "firm" ? lines.filter((l) => l.applies === false) : [];
  const byStage = groupByStage(shown);
  const needNow = shown.filter((l) => l.stage === "apply").length;

  return (
    <div className="stack cl-view">
      {STAGE_ORDER.map((stage) => {
        const group = byStage[stage];
        if (group.length === 0 && mode === "definition") return null;
        return (
          <section key={stage} className="stage-group" aria-label={STAGE_LABELS[stage]}>
            <h3>{STAGE_LABELS[stage]}{stage === "apply" && mode === "firm" ? <span className="small muted"> · needed now: {needNow}</span> : null}</h3>
            <p className="small muted cl-stage-note">{(mode === "firm" ? STAGE_OPENS : STAGE_OPENS_DEFINITION)[stage]}</p>
            {group.length === 0 ? (
              <p className="pb small muted">Nothing is needed at this point for these answers.</p>
            ) : (
              <ul className="cl-lines">
                {group.map((l) => <LineItem key={l.mergedKey} line={l} facts={facts} labels={labels} mode={mode} draftKinds={draftKinds} roleLabel={roleLabel} />)}
              </ul>
            )}
          </section>
        );
      })}

      {hidden.length > 0 ? (
        <Disclosure summary={`${hidden.length} ${hidden.length === 1 ? "line" : "lines"} in this checklist ${hidden.length === 1 ? "does" : "do"} not apply to this application. Show ${hidden.length === 1 ? "it" : "them"}.`}>
          <ul className="cl-lines">
            {hidden.map((l) => (
              <LineItem key={l.mergedKey} line={l} facts={facts} labels={labels} mode={mode} draftKinds={draftKinds} roleLabel={roleLabel}
                reasonText={`Does not apply. ${applicabilityReason(l, facts, labels)}`} />
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </div>
  );
}
