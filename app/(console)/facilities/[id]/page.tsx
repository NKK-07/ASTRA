"use client";
// One facility as a firm sees it before applying (docs/plan.md 6.1 "/facilities/[id]", M2-15): what it runs, what it will
// not accept, who to contact, and what the published checklist would ask for. Lines that depend on answers the firm has
// not given yet say “Applies only if …”. Eligibility rulings join this page in M3-05.
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import ChecklistView from "@/components/ChecklistView";
import RulingsList from "@/components/RulingsList";
import Shell from "@/components/Shell";
import { Banner, ButtonLink, EmptyState, Head, Panel, Tag } from "@/components/ui";
import { useApp } from "@/lib/client/store";
import { rulings } from "@/lib/core/eligibility";
import { roleLabel } from "@/lib/domain/roles";
import { conditionLabels, mergedPublished, publishedVersions } from "@/lib/domain/views/checklist";
import { facilityPage } from "@/lib/domain/views/directory";
import type { FacilityOrg } from "@/lib/domain/types";

const hours = (h: number): string => `${h} ${h === 1 ? "hour" : "hours"}`;

export default function FacilityPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const page = useMemo(() => facilityPage(db, session, id), [db, session, id]);
  const lines = useMemo(() => (page.status === "ok" ? mergedPublished(db, id, {}) : []), [db, page.status, id]);
  const labels = useMemo(() => conditionLabels(db, id), [db, id]);
  const customRoles = (db.orgs.find((o): o is FacilityOrg => o.kind === "facility" && o.id === id)?.customRoles) ?? [];
  const version = useMemo(() => publishedVersions(db, id), [db, id]);

  if (page.status === "unavailable") {
    return (
      <Shell title="Facility">
        <Head title="Facility" />
        <Panel>
          <EmptyState title="This facility is not accepting applications yet." action={<Link href="/facilities" className="btn">Find a facility</Link>} />
        </Panel>
      </Shell>
    );
  }

  const { facility: f, preview, canStartApplication } = page;
  // Which scheme the firm will choose is not known on this page, so the charges ruling says the waiver depends on it.
  const ruleList = rulings({ facilityKind: f.kindId, facilityName: f.name, checklistVersion: version.facility, funded: null, testsKnown: false, testCount: f.tests.length, excludedItems: f.excludedItems });
  return (
    <Shell title={f.name}>
      <Head
        eyebrow={<Link href="/facilities">Find a facility</Link>}
        title={f.name}
        sub={<>{f.kind} · {f.owningBody} · {f.location.city}, {f.location.state}</>}
        right={canStartApplication ? <ButtonLink href={`/applications/new?facility=${encodeURIComponent(f.id)}`} variant="primary">Start an application</ButtonLink> : undefined}
      />
      {preview ? <Banner title="Preview.">Firms cannot see this page until your facility is verified and has a test.</Banner> : null}

      <div className="grid g-37">
        <div className="stack">
          <Panel title="What it runs" meta={`${f.tests.length} ${f.tests.length === 1 ? "test" : "tests"}`}>
            {f.tests.length === 0 ? (
              <EmptyState title="No tests defined">The facility has not defined a test yet.</EmptyState>
            ) : (
              <ul className="plain-rows">
                {f.tests.map((t) => (
                  <li key={t.id} className="li">
                    <div className="x">
                      <b>{t.name}</b> {t.family ? <Tag>{t.family}</Tag> : null}
                      {t.standards.length ? <p className="small">Standards: {t.standards.join(", ")}</p> : null}
                      <p className="small muted">Trial {hours(t.trialHours)} · set-up {hours(t.setupHours)} · signed off by {t.signoffs.join(", ")}</p>
                      {t.acceptanceCriterion ? <p className="small muted">Acceptance criterion: {t.acceptanceCriterion}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="What the rules say">
            <RulingsList rulings={ruleList} />
          </Panel>

          <Panel title="What it needs from you">
            <div className="pb">
              <p className="small muted">
                {version.facility || version.platform
                  ? `From the published checklist (platform default v${version.platform || "–"}, ${f.name} v${version.facility || "–"}). Your answers when you apply decide which lines apply.`
                  : "No checklist has been published yet."}
              </p>
            </div>
            <ChecklistView lines={lines} facts={{}} labels={labels} roleLabel={(r) => roleLabel(r as never, customRoles)}
              empty={<p className="muted">Nothing is asked of firms yet.</p>} />
          </Panel>
        </div>

        <div className="stack">
          <Panel title="About">
            <div className="pb stack">
              {f.description ? <p>{f.description}</p> : <p className="muted">No description yet.</p>}
              <dl className="kv">
                <dt>Owner</dt><dd>{f.owningBody}</dd>
                <dt>Kind</dt><dd>{f.kind}</dd>
                <dt>Place</dt><dd>{[f.location.line1, f.location.line2, f.location.city, f.location.state, f.location.pin].filter(Boolean).join(", ")}</dd>
              </dl>
            </div>
          </Panel>

          <Panel title="Limits and exclusions">
            <div className="pb stack">
              <div>
                <h3>Items not accepted</h3>
                <p>{f.excludedItems || <span className="muted">None stated.</span>}</p>
              </div>
              <div>
                <h3>Safety limits</h3>
                <p>{f.safetyLimits || <span className="muted">None stated.</span>}</p>
              </div>
              {f.numericLimits.length ? (
                <dl className="kv">
                  {f.numericLimits.map((l) => (
                    <div key={`${l.label}|${l.unit}`} style={{ display: "contents" }}><dt>{l.label}</dt><dd>{l.value}{l.unit ? ` ${l.unit}` : ""}</dd></div>
                  ))}
                </dl>
              ) : null}
              <p className="small muted">Limits are shown for planning. The facility decides each application.</p>
            </div>
          </Panel>

          <Panel title="Who to contact">
            <div className="pb">
              <dl className="kv">
                <dt>Nodal officer</dt><dd>{f.nodalOfficer.name}, {f.nodalOfficer.designation}</dd>
                <dt>Email</dt><dd><a href={`mailto:${f.nodalOfficer.email}`}>{f.nodalOfficer.email}</a></dd>
                {f.nodalOfficer.phone ? <><dt>Phone</dt><dd>{f.nodalOfficer.phone}</dd></> : null}
              </dl>
            </div>
          </Panel>
        </div>
      </div>
    </Shell>
  );
}
