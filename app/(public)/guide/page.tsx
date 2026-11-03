"use client";
// Walk-through guide (docs/plan.md 6.1, CEO-2). In this version it lists the twelve stages and who acts first.
// Stages 1 and 2 are read from the data; the rest show "Not yet" until their screens exist (filled in M2-16 onwards).
// It creates no data.
import { Head, LoadingScreen, Panel, Tag, usePageTitle } from "@/components/ui";
import { useApp } from "@/lib/client/store";
import { platformIsSetUp } from "@/lib/domain/views/session";

const STAGES: { title: string; actor: string }[] = [
  { title: "The platform is set up", actor: "Whoever sets up this browser, as the first platform admin" },
  { title: "A MoD oversight account exists", actor: "A platform admin" },
  { title: "A facility is registered and verified", actor: "A facility owner registers; a platform admin verifies" },
  { title: "Staff and a confirmed range authority", actor: "The facility owner adds staff; a platform admin confirms the range authority" },
  { title: "Tests and a published checklist", actor: "The facility owner" },
  { title: "A firm is verified and has a product", actor: "A firm admin registers; a platform admin verifies" },
  { title: "An application is submitted", actor: "The firm admin" },
  { title: "A request is raised and answered", actor: "Facility staff ask; the firm answers" },
  { title: "The application is approved", actor: "The facility owner or operator" },
  { title: "A reserved window is published", actor: "The range authority" },
  { title: "A trial record is sealed and verified", actor: "Range staff and the firm" },
  { title: "MoD sees real demand", actor: "MoD oversight" }
];

export default function GuidePage() {
  usePageTitle("Guide");
  const db = useApp((s) => s.db);
  if (!db) return <LoadingScreen />;
  const done = [
    platformIsSetUp(db),
    db.memberships.some((m) => m.grants.some((g) => g.role === "mod_oversight" && g.status === "active"))
  ];
  const next = STAGES.findIndex((_, i) => !done[i]);
  return (
    <div className="stack doc">
      <Head title="Walk-through guide" sub="The stages of a full trial, from set-up to a sealed record, and who acts first. Nothing here creates data." />
      <Panel>
        <ol className="guide-list">
          {STAGES.map((s, i) => (
            <li key={s.title} className="li">
              <span className="num mono" aria-hidden="true">{i + 1}</span>
              <div className="x">
                <b>{s.title}</b>
                <span>{s.actor}</span>
              </div>
              {done[i] ? <Tag tone="ok">Done</Tag> : i === next ? <Tag tone="a">Next</Tag> : <Tag>Not yet</Tag>}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
