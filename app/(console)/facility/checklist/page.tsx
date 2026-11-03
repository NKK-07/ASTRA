"use client";
// The facility's checklist (docs/plan.md 6.1, M2-12). The owner and operators edit, preview, publish, export and print it;
// every other facility role can read it.
import ChecklistWorkspace from "@/components/ChecklistWorkspace";
import { RequireCap, useSessionView } from "@/components/Guard";
import Shell from "@/components/Shell";

function FacilityChecklist() {
  const name = useSessionView()?.current?.orgName ?? "your facility";
  return (
    <ChecklistWorkspace
      eyebrow="Facility" title="Checklist"
      sub={`What firms must provide when they apply to ${name}. Platform defaults come first and cannot be removed or made optional; you add your own lines, say when each is needed, and publish.`}
    />
  );
}

export default function FacilityChecklistPage() {
  return (
    <Shell title="Checklist" crumbs={[{ label: "Facility", href: "/facility" }, { label: "Checklist" }]}>
      <RequireCap cap="facility.review">
        <FacilityChecklist />
      </RequireCap>
    </Shell>
  );
}
