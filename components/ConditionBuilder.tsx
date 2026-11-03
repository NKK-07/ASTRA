"use client";
// “When does it apply?” in plain words (docs/plan.md 3.1, “Builder UI”). One level only: a mode (always / all of these /
// any of these) and rows of [what] [yes/no, or is / is not] [value]. The condition it produces is plain data built by
// buildCondition and read back by parseBuilder in lib/core/condition.ts. A condition that is deeper than one level (it
// can exist in imported data) is kept as it is and shown in words; the person may replace it.
//
// Everything is a native control, so the keyboard works without extra code: Tab through the rows, arrow keys in selects,
// Space on checkboxes, Enter in the value box adds a value.
import { useId, useMemo, useState } from "react";
import {
  buildCondition, describeCondition, parseBuilder,
  type BoolFact, type BuilderMode, type BuilderRow, type Condition, type DescribeLabels, type SetFact
} from "@/lib/core/condition";
import { FIRM_TYPES, PRODUCT_CATEGORY_SUGGESTIONS, SCHEMES, TEST_FAMILY_SUGGESTIONS } from "@/lib/core/reference";
import ChipInput from "./ChipInput";
import { Button, Select } from "./ui";

export interface BuilderQuestion { qid: string; text: string; retired?: boolean }

export interface ConditionBuilderProps {
  value: Condition;
  onChange: (next: Condition) => void;
  /** Questions a rule may use (the layer's own and the published platform ones). */
  questions: BuilderQuestion[];
  /** The test families the facility runs, offered as suggestions for “test family”. */
  families: string[];
  labels: DescribeLabels;
  disabled?: boolean;
}

export const MAX_BUILDER_ROWS = 6;

export const BOOL_FACT_LABELS: Record<BoolFact, string> = {
  funded_scheme: "Funded scheme", energetic_item: "Energetic item", first_time_here: "First trial at this facility"
};
export const SET_FACT_LABELS: Record<SetFact, string> = {
  test_family: "Test family", product_category: "Product category", scheme: "Scheme", firm_type: "Firm type"
};
const MODE_LABELS: Record<BuilderMode, string> = { always: "Always", all: "When all of these are true", any: "When any of these is true" };

/** The value of the “what” select for a row. */
const whatOf = (r: BuilderRow): string => (r.kind === "answer" ? `answer:${r.question}` : `${r.kind}:${r.fact}`);

function defaultRow(what: string): BuilderRow {
  const [kind, rest] = [what.slice(0, what.indexOf(":")), what.slice(what.indexOf(":") + 1)];
  if (kind === "answer") return { kind: "answer", question: rest, is: true };
  if (kind === "in") return { kind: "in", fact: rest as SetFact, values: [], is: true };
  return { kind: "fact", fact: rest as BoolFact, is: true };
}

function ValueChoices({ row, families, onChange, disabled }: { row: Extract<BuilderRow, { kind: "in" }>; families: string[]; onChange: (values: string[]) => void; disabled?: boolean }) {
  const toggle = (id: string, on: boolean) => onChange(on ? [...row.values, id] : row.values.filter((x) => x !== id));
  if (row.fact === "scheme" || row.fact === "firm_type") {
    const options = row.fact === "scheme" ? Object.entries(SCHEMES).map(([id, s]) => ({ id, label: s.name })) : FIRM_TYPES.map((t) => ({ id: t.id as string, label: t.label }));
    return (
      <fieldset className="field" disabled={disabled}>
        <legend>{SET_FACT_LABELS[row.fact]} <span className="req">(required)</span></legend>
        {options.map((o) => (
          <label key={o.id} className="cbx">
            <input type="checkbox" checked={row.values.includes(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>
    );
  }
  const suggestions = row.fact === "test_family" ? Array.from(new Set([...families, ...(families.length ? [] : TEST_FAMILY_SUGGESTIONS)])) : PRODUCT_CATEGORY_SUGGESTIONS;
  return (
    <ChipInput
      label={row.fact === "test_family" ? "Test families" : "Product categories"} noun={row.fact === "test_family" ? "family" : "category"}
      values={row.values} onChange={onChange} suggestions={suggestions} required max={20}
      hint={row.fact === "test_family" ? (families.length ? "Pick one of your tests’ families or type another, then press Enter." : "Type a family, then press Enter. Define tests first to get your own families as suggestions.") : "Type a category, then press Enter."}
    />
  );
}

export default function ConditionBuilder({ value, onChange, questions, families, labels, disabled = false }: ConditionBuilderProps) {
  const id = useId();
  const initial = useMemo(() => parseBuilder(value), []); // eslint-disable-line react-hooks/exhaustive-deps -- read once; the form remounts it for another line
  const [simple, setSimple] = useState(initial !== null);
  const [mode, setMode] = useState<BuilderMode>(initial?.mode ?? "always");
  const [rows, setRows] = useState<BuilderRow[]>(initial?.rows ?? []);

  function emit(nextMode: BuilderMode, nextRows: BuilderRow[]) {
    setMode(nextMode); setRows(nextRows);
    onChange(buildCondition(nextMode, nextRows));
  }

  const whatOptions = (current: string) => (
    <>
      <optgroup label="About the application">
        {(Object.keys(BOOL_FACT_LABELS) as BoolFact[]).map((f) => <option key={f} value={`fact:${f}`}>{BOOL_FACT_LABELS[f]}</option>)}
      </optgroup>
      <optgroup label="About the tests, product or firm">
        {(Object.keys(SET_FACT_LABELS) as SetFact[]).map((f) => <option key={f} value={`in:${f}`}>{SET_FACT_LABELS[f]}</option>)}
      </optgroup>
      {questions.some((q) => !q.retired || `answer:${q.qid}` === current) ? (
        <optgroup label="Your questions to the firm">
          {questions.filter((q) => !q.retired || `answer:${q.qid}` === current).map((q) => <option key={q.qid} value={`answer:${q.qid}`}>{q.text}{q.retired ? " (no longer used)" : ""}</option>)}
        </optgroup>
      ) : null}
    </>
  );

  if (!simple) {
    return (
      <fieldset className="field" disabled={disabled}>
        <legend>When does it apply? <span className="req">(required)</span></legend>
        <p className="notice">
          This condition is more complex than the form can show, so it is kept as it is: <b>{describeCondition(value, labels)}</b>.
        </p>
        <div className="row">
          <Button onClick={() => { setSimple(true); setMode("always"); setRows([]); onChange({ op: "always" }); }}>Replace it with a simple rule</Button>
        </div>
      </fieldset>
    );
  }

  const text = describeCondition(buildCondition(mode, rows), labels);

  return (
    <fieldset className="field cond-builder" disabled={disabled}>
      <legend>When does it apply? <span className="req">(required)</span></legend>
      <Select label="Applies" required value={mode} id={`${id}-mode`}
        onChange={(e) => {
          const m = e.target.value as BuilderMode;
          emit(m, m !== "always" && rows.length === 0 ? [defaultRow("fact:funded_scheme")] : rows);
        }}>
        {(Object.keys(MODE_LABELS) as BuilderMode[]).map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
      </Select>

      {mode !== "always" ? (
        <ol className="cond-rows">
          {rows.map((r, i) => {
            const setRow = (next: BuilderRow) => emit(mode, rows.map((x, j) => (j === i ? next : x)));
            const empty = r.kind === "in" && r.values.length === 0;
            return (
              <li key={i}>
                <fieldset className="cond-row">
                  <legend>Rule {i + 1}</legend>
                  <div className="grid g2">
                    <Select label="About" required value={whatOf(r)} id={`${id}-what-${i}`} onChange={(e) => setRow(defaultRow(e.target.value))}>
                      {whatOptions(whatOf(r))}
                    </Select>
                    {r.kind === "in" ? (
                      <Select label="Is" required value={r.is ? "is" : "is_not"} id={`${id}-is-${i}`} onChange={(e) => setRow({ ...r, is: e.target.value === "is" })}>
                        <option value="is">one of these</option>
                        <option value="is_not">not one of these</option>
                      </Select>
                    ) : (
                      <Select label={r.kind === "answer" ? "The answer is" : "Is it true?"} required value={r.is ? "yes" : "no"} id={`${id}-is-${i}`} onChange={(e) => setRow({ ...r, is: e.target.value === "yes" })}>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </Select>
                    )}
                  </div>
                  {r.kind === "in" ? <ValueChoices row={r} families={families} onChange={(values) => setRow({ ...r, values })} disabled={disabled} /> : null}
                  {empty ? <p className="error" role="alert">Choose at least one value for rule {i + 1}.</p> : null}
                  <div className="row">
                    <Button variant="ghost" onClick={() => emit(mode, rows.filter((_, j) => j !== i))} aria-label={`Remove rule ${i + 1}`}>Remove rule</Button>
                  </div>
                </fieldset>
              </li>
            );
          })}
        </ol>
      ) : null}

      {mode !== "always" ? (
        <div className="row">
          <Button onClick={() => emit(mode, [...rows, defaultRow("fact:energetic_item")])} disabled={rows.length >= MAX_BUILDER_ROWS}>Add a rule</Button>
          {rows.length >= MAX_BUILDER_ROWS ? <span className="hint">At most {MAX_BUILDER_ROWS} rules.</span> : null}
        </div>
      ) : null}
      <p className="hint cond-sentence" aria-live="polite">Applies: {text === "Always" ? "always" : text}.</p>
    </fieldset>
  );
}
