"use client";
// The checklist editor (docs/plan.md M2-11, DES-21): add, edit, move and remove the lines of a layer's DRAFT, write the
// yes/no questions conditions can use, and (for a facility) make a platform line stricter. Plain labels throughout; each
// line has a one-sentence preview. Every change is saved to the draft at once through editChecklistDraft, which sends the
// whole draft back; nothing reaches firms until the draft is published (ChecklistWorkspace).
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { dispatch } from "@/lib/client/store";
import {
  lineSentence, REQUIREMENT_EDITOR_LABELS, REQUIREMENTS, stricterThan, STAGE_LABELS, STAGE_ORDER, TYPE_LABELS, LINE_TYPES,
  MAX_DECLARATION_TEXT, MAX_LINE_NAME, MAX_LINE_REASON, MAX_QUESTION_TEXT,
  type ChecklistLine, type LineType, type Requirement, type Stage
} from "@/lib/core/checklist";
import { validateCondition, type Condition, type DescribeLabels } from "@/lib/core/condition";
import type { EditChecklistDraftInput, LineDraftInput } from "@/lib/domain/commands/checklist";
import type { FileInput } from "@/lib/domain/files";
import { draftToInput, type ChecklistModel } from "@/lib/domain/views/checklist";
import ConditionBuilder from "./ConditionBuilder";
import FileLink from "./FileLink";
import FilePicker from "./FilePicker";
import { Alert, Button, Checkbox, EmptyState, Input, Panel, RadioGroup, Select, StatusLine, Tag, Textarea, useFocusFirstInvalid } from "./ui";

export const PLATFORM_LOCK_NOTE = "Platform default: cannot be removed or made optional";
export const EMPTY_FACILITY_TITLE = "No facility lines yet";
export const EMPTY_FACILITY_BODY = "Firms will see only platform defaults. Add the documents and declarations your facility needs, choose when each is needed, then publish.";
export const EMPTY_PLATFORM_TITLE = "No platform-wide lines";
export const EMPTY_PLATFORM_BODY = "Lines published here apply to every facility's checklist and cannot be removed or relaxed by a facility. Add one only if every applicant everywhere must provide it.";

const REQUIREMENT_HINTS: Record<Requirement, string> = {
  required: "The firm cannot submit (or move on) without it.",
  waivable: "The firm can ask to skip it and give a reason. You decide.",
  optional: "The firm may leave it out."
};

type Errors = Partial<Record<"name" | "reason" | "declaration" | "condition" | "roles", string>>;

// ---------- one line ----------

function LineForm({ model, labels, seed, busy, onSave, onCancel }: {
  model: ChecklistModel; labels: DescribeLabels; seed: LineDraftInput | null; busy: boolean;
  onSave: (line: LineDraftInput) => Promise<boolean>; onCancel: () => void;
}) {
  const [name, setName] = useState(seed?.name ?? "");
  const [reason, setReason] = useState(seed?.reason ?? "");
  const [type, setType] = useState<LineType>(seed?.type ?? "file");
  const [declaration, setDeclaration] = useState(seed?.declarationText ?? "");
  const [requirement, setRequirement] = useState<Requirement>(seed?.requirement ?? "required");
  const [stage, setStage] = useState<Stage>(seed?.stage ?? "apply");
  const [condition, setCondition] = useState<Condition>(seed?.condition ?? { op: "always" });
  const [template, setTemplate] = useState<FileInput | null>(seed?.templateFile ? { ...seed.templateFile, unclassified: true } : null);
  const [pickedRoles, setPicked] = useState<string[]>(seed?.visibleToRoles ?? []);
  const [restricted, setRestricted] = useState((seed?.visibleToRoles?.length ?? 0) > 0);
  const [errors, setErrors] = useState<Errors>({});
  const formRef = useFocusFirstInvalid(errors);
  const nameRef = useRef<HTMLInputElement>(null);
  const conditionError = useRef<HTMLParagraphElement>(null);
  useEffect(() => { nameRef.current?.focus(); }, []);
  // the condition has no single input to mark invalid, so its message takes focus when nothing above it is wrong
  useEffect(() => { if (errors.condition && !errors.name && !errors.reason && !errors.declaration) conditionError.current?.focus(); }, [errors]);

  const knownQuestions = useMemo(() => new Set(model.questions.map((q) => q.qid)), [model.questions]);
  const sentence = name.trim() ? lineSentence({ type, name: name.trim(), requirement, stage, condition }, labels) : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const errs: Errors = {};
    if (!name.trim()) errs.name = "Say what the firm must provide.";
    else if (name.trim().length > MAX_LINE_NAME) errs.name = `Use at most ${MAX_LINE_NAME} characters.`;
    if (!reason.trim()) errs.reason = "Say why you need it. The firm sees this.";
    else if (reason.trim().length > MAX_LINE_REASON) errs.reason = `Use at most ${MAX_LINE_REASON} characters.`;
    if (type === "declaration" && !declaration.trim()) errs.declaration = "Write the declaration the firm must accept.";
    const problems = validateCondition(condition, { knownQuestions });
    if (problems.length) errs.condition = problems[0];
    if (restricted && pickedRoles.length === 0) errs.roles = "Choose at least one role, or choose “Everyone at the facility”.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const line: LineDraftInput = {
      ...(seed?.key ? { key: seed.key } : {}),
      name: name.trim(), reason: reason.trim(), type, ...(type === "declaration" ? { declarationText: declaration.trim() } : {}),
      requirement, stage, condition, ...(template ? { templateFile: template } : {}),
      ...(seed?.validityCheckStage ? { validityCheckStage: seed.validityCheckStage } : {}),
      visibleToRoles: restricted ? (pickedRoles as LineDraftInput["visibleToRoles"]) : []
    };
    await onSave(line);
  }

  return (
    <form ref={formRef} className="pb stack" onSubmit={submit} noValidate>
      <Input ref={nameRef} label="What the firm must provide" required value={name} maxLength={MAX_LINE_NAME} onChange={(e) => setName(e.target.value)} error={errors.name}
        hint="A short name, for example “Sanction letter”." />
      <Textarea label="Why you need it (the firm sees this)" required value={reason} maxLength={MAX_LINE_REASON} rows={3} onChange={(e) => setReason(e.target.value)} error={errors.reason} />
      <div className="grid g2">
        <Select label="Type of answer" required value={type} onChange={(e) => setType(e.target.value as LineType)}>
          {LINE_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
        </Select>
        <Select label="When it is needed" required value={stage} onChange={(e) => setStage(e.target.value as Stage)}
          hint="Firms see later stages as upcoming. You can open a stage early on an application.">
          {STAGE_ORDER.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
        </Select>
      </div>
      {type === "declaration" ? (
        <Textarea label="The declaration the firm must accept" required value={declaration} maxLength={MAX_DECLARATION_TEXT} rows={4} onChange={(e) => setDeclaration(e.target.value)} error={errors.declaration} />
      ) : null}
      <RadioGroup legend="How strict is it" required value={requirement} onChange={(v) => setRequirement(v as Requirement)}
        options={[...REQUIREMENTS].reverse().map((r) => ({ value: r, label: REQUIREMENT_EDITOR_LABELS[r], hint: REQUIREMENT_HINTS[r] }))} />

      <ConditionBuilder value={condition} onChange={setCondition} questions={model.questions} families={model.families} labels={labels} />
      {errors.condition ? <p ref={conditionError} className="error" role="alert" tabIndex={-1}>{errors.condition}</p> : null}

      <fieldset className="field" aria-invalid={errors.roles ? true : undefined}>
        <legend>Who at your facility can open it? <span className="req">(required)</span></legend>
        <p className="hint">This limits who can open the firm’s reply. The facility owner can always open it.</p>
        <label className="cbx">
          <input type="radio" name="line-visibility" checked={!restricted} onChange={() => setRestricted(false)} />
          <span>Everyone at the facility</span>
        </label>
        <label className="cbx">
          <input type="radio" name="line-visibility" checked={restricted} onChange={() => setRestricted(true)} />
          <span>Only these roles</span>
        </label>
        {restricted ? (
          <div className="stack" role="group" aria-label="Roles that can open it">
            {model.roleChoices.map((c) => (
              <Checkbox key={c.role} label={c.label} checked={pickedRoles.includes(c.role)} onChange={(e) => setPicked(e.target.checked ? [...pickedRoles, c.role] : pickedRoles.filter((x) => x !== c.role))} />
            ))}
            {errors.roles ? <p className="error" role="alert">{errors.roles}</p> : null}
          </div>
        ) : null}
      </fieldset>

      <div className="field">
        <p className="field-title">Template file <span className="req">(optional)</span></p>
        <p className="hint">A form the firm downloads, fills in and sends back. Leave empty if there is none.</p>
        {template ? (
          <ul className="file-list" aria-label="Template file">
            <li className="file-row">
              <FileLink file={template} />
              <Button variant="ghost" onClick={() => setTemplate(null)} aria-label={`Remove template ${template.name}`}>Remove</Button>
            </li>
          </ul>
        ) : (
          <FilePicker value={[]} onChange={(next) => setTemplate(next[0] ?? null)} label="Choose the template" multiple={false} max={1} />
        )}
      </div>

      <div className="preview-sentence" aria-live="polite">
        <p className="small muted">What the firm will read</p>
        <p>{sentence || "Fill in the name to see how this line reads."}</p>
      </div>

      <div className="row">
        <Button type="submit" variant="primary" busy={busy} busyLabel="Saving…">{seed ? "Save line" : "Add line"}</Button>
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

// ---------- the editor ----------

export default function ChecklistEditor({ model, labels }: { model: ChecklistModel; labels: DescribeLabels }) {
  const { draft } = model;
  const [form, setForm] = useState<{ seed: LineDraftInput | null; n: number } | null>(null);
  const [alert, setAlert] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const base = useMemo(() => draftToInput(draft), [draft]);
  const formPanel = useRef<HTMLDivElement>(null);

  /** Sends the whole draft. Resolves true when it was saved. */
  async function save(next: EditChecklistDraftInput, message: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setAlert(""); setStatus("Saving…");
    try {
      await dispatch("editChecklistDraft", next);
      setStatus(message);
      return true;
    } catch (e) {
      setStatus("");
      setAlert((e as Error).message || "Something went wrong. Nothing was saved.");
      return false;
    } finally { setBusy(false); }
  }

  const openForm = (seed: LineDraftInput | null) => {
    setAlert(""); setStatus("");
    setForm({ seed, n: (form?.n ?? 0) + 1 });
    requestAnimationFrame(() => formPanel.current?.scrollIntoView?.({ block: "nearest" }));
  };

  async function saveLine(line: LineDraftInput): Promise<boolean> {
    const lines = line.key ? base.lines.map((l) => (l.key === line.key ? line : l)) : [...base.lines, line];
    const ok = await save({ ...base, lines }, line.key ? `Saved “${line.name}” in the draft.` : `Added “${line.name}” to the draft.`);
    if (ok) setForm(null);
    return ok;
  }
  const move = (i: number, d: -1 | 1) => {
    const lines = [...base.lines];
    const [x] = lines.splice(i, 1);
    lines.splice(i + d, 0, x);
    void save({ ...base, lines }, `Moved “${x.name}” ${d < 0 ? "up" : "down"}.`);
  };
  const remove = (i: number) => {
    const gone = base.lines[i];
    if (form?.seed?.key === gone.key) setForm(null);
    void save({ ...base, lines: base.lines.filter((_, j) => j !== i) }, `Removed “${gone.name}” from the draft. Firms see no change until you publish.`);
  };
  const setOverride = (key: string, requirement: string) => {
    const others = base.overrides!.filter((o) => !(o.target.layer === "platform" && o.target.key === key));
    const keep = base.overrides!.find((o) => o.target.layer === "platform" && o.target.key === key);
    const overrides = requirement
      ? [...others, { ...(keep ?? { target: { layer: "platform" as const, key } }), requirement: requirement as Requirement }]
      : keep?.visibleToRoles ? [...others, { target: keep.target, visibleToRoles: keep.visibleToRoles }] : others;
    void save({ ...base, overrides }, requirement ? "Made the platform line stricter in your draft." : "Removed your change to the platform line.");
  };

  // questions
  const [newQuestion, setNewQuestion] = useState("");
  const [questionError, setQuestionError] = useState("");
  async function addQuestion(e: FormEvent) {
    e.preventDefault();
    if (!newQuestion.trim()) { setQuestionError("Write the question."); return; }
    setQuestionError("");
    if (await save({ ...base, questions: [...base.questions, { text: newQuestion.trim() }] }, `Added the question “${newQuestion.trim()}”. Use it under “When does it apply?”.`)) setNewQuestion("");
  }
  const toggleRetired = (key: string) => {
    const q = base.questions.find((x) => x.key === key)!;
    void save({ ...base, questions: base.questions.map((x) => (x.key === key ? { key, text: x.text, ...(x.retired ? {} : { retired: true }) } : x)) },
      q.retired ? `“${q.text}” is in use again.` : `“${q.text}” is no longer used. Lines that use it keep working.`);
  };

  const noLines = base.lines.length === 0;

  return (
    <div className="stack">
      <Alert>{alert}</Alert>
      <StatusLine>{status}</StatusLine>

      {model.platformLines.length > 0 ? (
        <Panel title={`Platform lines (${model.platformLines.length})`} meta={`Platform checklist version ${model.platformVersion}`}>
          <ul className="plain-rows">
            {model.platformLines.map((p) => {
              const stricter = stricterThan(p.requirement);
              const effective = p.override?.requirement ?? p.requirement;
              return (
                <li key={p.key} className="li">
                  <div className="x">
                    <b>{p.name}</b>
                    <span>{REQUIREMENT_EDITOR_LABELS[effective]} · {STAGE_LABELS[p.line.stage]}</span>
                    <span className="small muted block"><LockIcon /> {PLATFORM_LOCK_NOTE}</span>
                    {p.override?.requirement ? <span className="small block">Your draft makes it stricter: {REQUIREMENT_EDITOR_LABELS[p.override.requirement]}.</span> : null}
                  </div>
                  {stricter.length ? (
                    <Select label="Make stricter" required={false} value={p.override?.requirement ?? ""} disabled={busy}
                      onChange={(e) => setOverride(p.key, e.target.value)}>
                      <option value="">No change</option>
                      {stricter.map((r) => <option key={r} value={r}>{REQUIREMENT_EDITOR_LABELS[r]}</option>)}
                    </Select>
                  ) : <span className="small muted">Already the strictest</span>}
                </li>
              );
            })}
          </ul>
        </Panel>
      ) : null}

      <Panel title={`${model.kind === "platform" ? "Platform" : "Your"} lines in this draft (${base.lines.length})`}
        actions={<Button variant="primary" onClick={() => openForm(null)}>Add a line</Button>}>
        {noLines ? (
          <EmptyState title={model.kind === "platform" ? EMPTY_PLATFORM_TITLE : EMPTY_FACILITY_TITLE}
            action={<Button variant="primary" onClick={() => openForm(null)}>Add a line</Button>}>
            {model.kind === "platform" ? EMPTY_PLATFORM_BODY : EMPTY_FACILITY_BODY}
          </EmptyState>
        ) : (
          <ol className="plain-rows">
            {draft.lines.map((l, i) => (
              <li key={l.key} className="li line-row">
                <div className="x">
                  <b>{l.name}</b>
                  <span>{TYPE_LABELS[l.type]} · {REQUIREMENT_EDITOR_LABELS[l.requirement]} · {STAGE_LABELS[l.stage]}</span>
                  <span className="small block">{lineSentence(l, labels)}</span>
                  <span className="small muted block">{whoCanOpen(l, model)}</span>
                  {l.templateFile ? <span className="small block">Template: <FileLink file={l.templateFile} /></span> : null}
                </div>
                <div className="row line-actions">
                  <Button onClick={() => openForm(base.lines[i])} aria-label={`Edit ${l.name}`} disabled={busy}>Edit</Button>
                  <Button onClick={() => move(i, -1)} disabled={busy || i === 0} aria-label={`Move ${l.name} up`}>Up</Button>
                  <Button onClick={() => move(i, 1)} disabled={busy || i === draft.lines.length - 1} aria-label={`Move ${l.name} down`}>Down</Button>
                  <Button onClick={() => remove(i)} disabled={busy} aria-label={`Remove ${l.name} from the draft`}>Remove</Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <div ref={formPanel}>
        {form ? (
          <Panel title={form.seed ? `Edit ${form.seed.name}` : "Add a line"}>
            <LineForm key={form.n} model={model} labels={labels} seed={form.seed} busy={busy} onSave={saveLine} onCancel={() => setForm(null)} />
          </Panel>
        ) : null}
      </div>

      <Panel title={`Questions for the firm (${draft.questions.filter((q) => !q.retired).length})`}>
        <div className="pb stack">
          <p className="hint">A question is a yes or no the firm answers when it applies. Use it under “When does it apply?” so a line shows only when the answer matches. A question cannot be deleted; stop using it instead.</p>
          {draft.questions.length > 0 ? (
            <ul className="plain-rows">
              {draft.questions.map((q) => (
                <li key={q.key} className="li">
                  <div className="x"><b>{q.text}</b>{q.retired ? <span>No longer used</span> : null}</div>
                  {q.retired ? <Tag>No longer used</Tag> : null}
                  <Button onClick={() => toggleRetired(q.key)} disabled={busy} aria-label={`${q.retired ? "Use again" : "Stop using"}: ${q.text}`}>{q.retired ? "Use again" : "Stop using"}</Button>
                </li>
              ))}
            </ul>
          ) : <p className="small muted">No questions yet.</p>}
          <form className="stack" onSubmit={addQuestion} noValidate>
            <Input label="New question" required={false} value={newQuestion} maxLength={MAX_QUESTION_TEXT} onChange={(e) => setNewQuestion(e.target.value)} error={questionError}
              hint="For example “Has the item been fired before?”. The firm answers yes or no." />
            <div className="row"><Button type="submit" busy={busy} busyLabel="Saving…">Add question</Button></div>
          </form>
        </div>
      </Panel>
    </div>
  );
}

function LockIcon() {
  return (
    <svg className="lock-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect x="3" y="7" width="10" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function whoCanOpen(l: ChecklistLine, model: ChecklistModel): string {
  if (l.visibleToRoles.length === 0) return "Everyone at the facility can open the reply.";
  const names = l.visibleToRoles.map((r) => model.roleChoices.find((c) => c.role === r)?.label ?? r);
  return `Only ${names.join(", ")} and the facility owner can open the reply.`;
}
