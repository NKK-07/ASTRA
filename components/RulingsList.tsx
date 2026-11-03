import { OUTCOME_WORD, sourceLine, type Ruling } from "@/lib/core/eligibility";
import { Tag, type Tone } from "./ui";

const TONE: Record<Ruling["outcome"], Tone> = { yes: "ok", no: "r", note: "i" };

/**
 * What the rules say, one block per ruling (docs/plan.md M3-05, DES-30): the outcome as a word ("Yes", "No", "Note"), the
 * ruling in bold, a sentence of explanation, and where it comes from in 13 px muted text. Built from rulings() in lib/core.
 */
export default function RulingsList({ rulings, label = "What the rules say" }: { rulings: Ruling[]; label?: string }) {
  if (rulings.length === 0) return null;
  return (
    <ul className="plain-rows" aria-label={label}>
      {rulings.map((r) => (
        <li key={r.id} className="li">
          <Tag tone={TONE[r.outcome]}>{OUTCOME_WORD[r.outcome]}</Tag>
          <div className="x">
            <b>{r.title}</b>
            <p className="small">{r.text}</p>
            <p className="small muted">{sourceLine(r.source)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
