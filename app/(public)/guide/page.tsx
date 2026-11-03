"use client";
// Walk-through guide (docs/plan.md 6.1, CEO-2). Twelve stages read from the data in this browser: Done, Next or Not yet,
// who acts next (by role and registered name) and a link. Stages 1 to 6 are computed; 7 to 12 show "Not yet" until later
// tasks compute them (lib/domain/views/guide.ts, LATER_STAGES). It creates no data and is readable signed out.
import Link from "next/link";
import { Head, LoadingScreen, Panel, Tag, usePageTitle } from "@/components/ui";
import { useApp } from "@/lib/client/store";
import { guideStages } from "@/lib/domain/views/guide";

const TAG = {
  done: <Tag tone="ok">Done</Tag>,
  next: <Tag tone="a">Next</Tag>,
  not_yet: <Tag>Not yet</Tag>
} as const;

export default function GuidePage() {
  usePageTitle("Guide");
  const db = useApp((s) => s.db);
  if (!db) return <LoadingScreen />;
  const stages = guideStages(db);
  return (
    <div className="stack doc">
      <Head title="Walk-through guide" sub="The stages of a full trial, from set-up to a sealed record, and who acts first. It is read from what has been set up in this browser. Nothing here creates data." />
      <Panel>
        <ol className="guide-list">
          {stages.map((s) => (
            <li key={s.n} className="li">
              <span className="num mono" aria-hidden="true">{s.n}</span>
              <div className="x">
                <b>{s.title}</b>
                <span>{s.state === "done" ? "Done by: " : "Who acts: "}{s.actor}</span>
                {s.detail ? <span className="small muted">{s.detail}</span> : null}
                {s.link && s.state !== "not_yet" ? <Link href={s.link.href} className="small">{s.link.label}</Link> : null}
              </div>
              {TAG[s.state]}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
