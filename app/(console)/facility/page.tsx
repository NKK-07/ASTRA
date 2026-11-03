"use client";
// The facility's overview (docs/plan.md 6.1, M2-06): the verification notice, set-up steps for an owner, and “Waiting for
// you” for everyone, worked out from what their roles can act on. A section with nothing in it is not shown.
import Link from "next/link";
import { useMemo } from "react";
import { RequireCap } from "@/components/Guard";
import NextSteps, { type NextStep } from "@/components/NextSteps";
import ResubmitForm from "@/components/ResubmitForm";
import Shell from "@/components/Shell";
import StatusTag from "@/components/StatusTag";
import { VerificationBanner } from "@/components/VerificationBadge";
import { Banner, EmptyState, Head, Panel } from "@/components/ui";
import { formatDate } from "@/lib/client/format";
import { useApp } from "@/lib/client/store";
import { can } from "@/lib/domain/permissions";
import { facilityOverview, type OwnerStep } from "@/lib/domain/views/facility";

const STEP_TEXT: Record<OwnerStep["key"], { title: string; description: string; label: string; href: string }> = {
  profile: { title: "Fill in your facility profile", description: "Say what you do not accept, your safety limits and who firms should contact.", label: "Open profile", href: "/facility/profile" },
  test: { title: "Add a test", description: "Firms cannot apply until you define at least one test, with its hours and who signs the trial record.", label: "Add a test", href: "/facility/tests" },
  checklist: { title: "Publish your checklist", description: "Choose what firms must provide. Until you publish, firms see only the platform defaults.", label: "Open checklist", href: "/facility/checklist" },
  staff: { title: "Add your staff", description: "Operators, safety officers, range officers and QA liaison each see and do different things.", label: "Add staff", href: "/facility/staff" },
  range_authority: { title: "Appoint a range authority", description: "The range authority sets the priority rule and runs the reserved window. A platform admin must confirm the appointment.", label: "Appoint", href: "/facility/staff" }
};

function Overview() {
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const overview = useMemo(() => facilityOverview(db, session), [db, session]);
  if (!overview) return null;
  const { facility, steps, waiting, rangeAuthority } = overview;

  const nextSteps: NextStep[] = steps.map((s) => {
    const t = STEP_TEXT[s.key];
    return {
      key: s.key, title: t.title, optional: s.optional, doneOn: s.doneOn,
      description: s.key === "range_authority" && s.waitingForAdmin ? "Appointed. Waiting for a platform admin to confirm it." : t.description,
      action: { label: t.label, href: t.href }
    };
  });
  const nothing = nextSteps.length === 0 && waiting.length === 0 && !rangeAuthority && !overview.pendingRangeAuthority;

  return (
    <>
      <Head eyebrow="Facility" title={facility.name} />
      <VerificationBanner org={facility} />
      {facility.verification.status === "rejected" && can(db, session, "facility.edit_profile") ? <ResubmitForm /> : null}
      {overview.pendingRangeAuthority ? (
        <Banner title="Waiting for confirmation." role="status">Your appointment as range authority is waiting for a platform admin to confirm it.</Banner>
      ) : null}

      {waiting.length > 0 ? (
        <Panel title="Waiting for you">
          <ul className="waiting-list" aria-label="Waiting for you">
            {waiting.map((w) => (
              <li key={w.key} className="li">
                <span className="count">{w.count}</span>
                <div className="x"><Link href={w.href}>{w.label}</Link></div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {rangeAuthority ? (
        <Panel title="Reserved window and priority rule">
          <dl className="kv pb">
            <dt>Priority rule</dt>
            <dd>Version {rangeAuthority.ruleVersion} · <Link href="/facility/rule">Open the rule</Link></dd>
            <dt>Current window</dt>
            <dd>
              {rangeAuthority.window
                ? <><StatusTag subject={{ kind: "window", status: rangeAuthority.window.status }} /> requests close {formatDate(rangeAuthority.window.closesOn)} · <Link href={`/windows/${rangeAuthority.window.id}`}>Open the window</Link></>
                : <>No window yet · <Link href="/windows">Create one</Link></>}
            </dd>
            <dt>Next</dt>
            <dd>{rangeAuthority.nextAction}</dd>
          </dl>
        </Panel>
      ) : null}

      {nextSteps.length > 0 ? <NextSteps steps={nextSteps} title="Set up your facility" /> : null}

      {nothing ? (
        <Panel>
          <EmptyState title="Nothing is waiting for you">New work for your role appears here as firms apply.</EmptyState>
        </Panel>
      ) : null}
    </>
  );
}

export default function FacilityPage() {
  return (
    <Shell title="Overview">
      <RequireCap cap={["facility.review", "facility.edit_profile"]}>
        <Overview />
      </RequireCap>
    </Shell>
  );
}
