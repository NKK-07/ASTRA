"use client";
// Section 2 of the firm workspace: the yes/no questions this checklist depends on, including whether the item is energetic
// (docs/plan.md 6.5, M3-07). Editable while the application is a draft; afterwards the answers are shown as they were fixed.
import { useState } from "react";
import { dispatch } from "@/lib/client/store";
import type { QuestionPrompt } from "@/lib/domain/views/application";
import { inputDomId, inputKey } from "@/lib/domain/views/workspace";
import { Alert, Panel, RadioGroup, StatusLine } from "../ui";

const answerValue = (a: boolean | null): string => (a === null ? "" : a ? "yes" : "no");

export default function QuestionsPanel({ applicationId, questions, editable }: { applicationId: string; questions: QuestionPrompt[]; editable: boolean }) {
  const [busyKey, setBusyKey] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  if (questions.length === 0) return null;

  async function answer(q: QuestionPrompt, value: string) {
    if (busyKey) return;
    const yes = value === "yes";
    setBusyKey(inputKey(q.input)); setError(""); setMessage("");
    try {
      if (q.input.kind === "fact" && q.input.fact === "energetic_item") await dispatch("updateDraft", { applicationId, energeticItem: yes });
      else if (q.input.kind === "question") await dispatch("updateDraft", { applicationId, answers: { [q.input.qid]: yes } });
      setMessage("Saved. The list below is updated for your answer.");
    } catch (e) {
      setError((e as Error).message || "Something went wrong. Nothing was saved.");
    } finally {
      setBusyKey("");
    }
  }

  return (
    <Panel title="Questions this checklist depends on" meta={`${questions.filter((q) => q.answer !== null).length} of ${questions.length} answered`}>
      <div className="pb stack">
        {questions.map((q) => {
          const askable = editable && (q.input.kind === "question" || q.input.fact === "energetic_item");
          return (
            <div key={inputKey(q.input)} id={inputDomId(q.input)}>
              {askable ? (
                <RadioGroup legend={q.prompt} required value={answerValue(q.answer)} onChange={(v) => answer(q, v)}
                  options={[{ value: "yes", label: "Yes", disabled: !!busyKey }, { value: "no", label: "No", disabled: !!busyKey }]} />
              ) : (
                <p><b>{q.prompt}</b> <span>{q.answer === null ? "Not answered." : q.answer ? "Yes." : "No."}</span></p>
              )}
            </div>
          );
        })}
        <Alert>{error}</Alert>
        <StatusLine>{busyKey ? "Saving…" : message}</StatusLine>
      </div>
    </Panel>
  );
}
