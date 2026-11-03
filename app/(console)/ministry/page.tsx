"use client";
// The MoD view (docs/plan.md 6.1, 6.5, T-007). Until a verified proof range exists it is one page-level state:
// "No data yet". The aggregate panels arrive with M4-11; every figure there is computed from records in this browser.
// This page is also the home of MoD oversight accounts, so it must exist: without it /home would loop through the 404 page.
import Shell from "@/components/Shell";
import { RequireCap } from "@/components/Guard";
import { EmptyState, Head, Panel } from "@/components/ui";

export default function MinistryPage() {
  return (
    <Shell title="Insights">
      <Head title="Insights" />
      <RequireCap cap="oversight.view">
        <Panel>
          <EmptyState title="No data yet" as="h2">
            Nothing to report yet. Figures appear once a proof range is verified and opens a reserved window. Every figure here is computed from records in this browser.
          </EmptyState>
        </Panel>
      </RequireCap>
    </Shell>
  );
}
