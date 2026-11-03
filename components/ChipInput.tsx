"use client";
// A list of short text values entered one at a time (for example the standards a test follows). Type a value and press
// Enter or "Add"; each value is a chip with a Remove button. Suggestions come from a native <datalist>, so a value that is
// not on the list is still accepted.
import { useId, useState, type KeyboardEvent } from "react";
import { norm } from "@/lib/core/norm";
import { Button } from "./ui";

export interface ChipInputProps {
  label: string;
  /** Names the thing being added, for the button and the remove buttons: "standard". */
  noun: string;
  values: string[];
  onChange: (values: string[]) => void;
  suggestions?: string[];
  hint?: string;
  maxLength?: number;
  max?: number;
  /** Says “(required)” instead of “(optional)” next to the label. */
  required?: boolean;
}

export default function ChipInput({ label, noun, values, onChange, suggestions = [], hint, maxLength = 80, max = 20, required = false }: ChipInputProps) {
  const id = useId();
  const [draft, setDraft] = useState("");

  function add() {
    const v = draft.trim().replace(/\s+/g, " ");
    if (!v) return;
    if (!values.some((x) => norm(x) === norm(v)) && values.length < max) onChange([...values, v]);
    setDraft("");
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") { e.preventDefault(); add(); }
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label} <span className="req">({required ? "required" : "optional"})</span></label>
      {hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}
      {values.length > 0 ? (
        <ul className="chips" aria-label={`${label} added`}>
          {values.map((v) => (
            <li key={v} className="chip">
              <span>{v}</span>
              <button type="button" aria-label={`Remove ${noun} ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>×</button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="chip-row">
        <input id={id} className="input" value={draft} maxLength={maxLength} list={suggestions.length ? `${id}-list` : undefined} autoComplete="off"
          aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
        <Button onClick={add} disabled={!draft.trim() || values.length >= max}>Add {noun}</Button>
      </div>
      {suggestions.length ? <datalist id={`${id}-list`}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist> : null}
    </div>
  );
}
