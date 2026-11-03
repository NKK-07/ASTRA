"use client";
// The platform checklist (docs/plan.md 6.1, M2-12): lines every firm everywhere must provide. Facilities can add to them and
// make them stricter, never remove or relax them. Only a platform admin edits and publishes it.
import ChecklistWorkspace from "@/components/ChecklistWorkspace";
import { RequireCap } from "@/components/Guard";
import Shell from "@/components/Shell";

export default function PlatformChecklistPage() {
  return (
    <Shell title="Platform checklist" crumbs={[{ label: "Admin", href: "/admin" }, { label: "Platform checklist" }]}>
      <RequireCap cap="platform.edit_checklist">
        <ChecklistWorkspace
          eyebrow="Platform" title="Platform checklist"
          sub="Lines that appear in every facility's checklist. Add one only if every applicant everywhere must provide it. Nothing is added for you."
        />
      </RequireCap>
    </Shell>
  );
}
