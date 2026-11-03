"use client";
// Placeholder so /book (redirected here) does not 404. Reserved windows are built in a later milestone (M4);
// until then this page shows the empty state for the person's role (docs/plan.md 6.1).
import Shell from "@/components/Shell";
import { useSessionView } from "@/components/Guard";
import { EmptyState, Head, Panel } from "@/components/ui";
import { useApp } from "@/lib/client/store";

export default function WindowsPage() {
  const db = useApp((s) => s.db);
  const view = useSessionView();
  const cur = view?.current;
  const facility = cur?.orgKind === "facility" ? db?.orgs.find((o) => o.id === cur.orgId && o.kind === "facility") : undefined;
  const proofRange = facility?.kind === "facility" && facility.facilityKind === "proof_range";

  let title = "No reserved windows yet";
  let body = "Create one window per quarter. The SOP reserves three days per quarter at proof ranges for developmental projects.";
  if (cur?.orgKind === "facility" && !proofRange) {
    title = "Reserved windows apply to proof ranges only (SOP).";
    body = "Agree trial dates directly with approved applicants.";
  } else if (cur?.orgKind === "firm") {
    title = "No reserved windows available to you";
    body = "Windows appear here once a proof range has approved one of your applications and opened a window.";
  } else if (cur?.orgKind === "platform") {
    title = "No reserved windows created yet.";
    body = "";
  }

  return (
    <Shell title="Reserved windows">
      <Head title="Reserved windows" />
      <Panel><EmptyState title={title}>{body}</EmptyState></Panel>
    </Shell>
  );
}
