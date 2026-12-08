// The pipeline a trial travels through: firm, test range, quality assurance, buyer. Each station says what the sealed
// trail holds for it, or that the pipeline reaches it in phase 2.
import type { Station } from "@/lib/domain/views/passport";

export default function PipelineStrip({ stations }: { stations: Station[] }) {
  return (
    <ol className="pipeline" aria-label="The pipeline this trial went through">
      {stations.map((s) => (
        <li key={s.key} className={`pipeline-st ${s.state === "done" ? "is-done" : "is-next"}`}>
          <span className="pipeline-mark" aria-hidden="true">{s.state === "done" ? "✓" : "…"}</span>
          <b>{s.title}</b>
          <span className="pipeline-state">{s.state === "done" ? "In the sealed trail" : "Phase 2"}</span>
          {s.lines.map((l, i) => <span key={i} className="pipeline-line">{l}</span>)}
        </li>
      ))}
    </ol>
  );
}
