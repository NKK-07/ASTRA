"use client";
// Parked features land here from the retired routes (docs/plan.md 1.3, 6.1 and 6.7).
import { useQuery } from "@/lib/client/query";
import { ButtonLink, Head, Panel, usePageTitle } from "@/components/ui";

const FEATURES: Record<string, string> = {
  qa: "QA inspection",
  buyer: "Buyer matching",
  programme: "Programme body confirmation",
  order: "Prototype-to-order tracking"
};

export default function LaterPage() {
  usePageTitle("Not part of this prototype");
  const key = useQuery().feature ?? "";
  const feature = Object.prototype.hasOwnProperty.call(FEATURES, key) ? FEATURES[key] : "This feature";
  return (
    <div className="stack">
      <Head title="Not part of this prototype" />
      <Panel>
        <div className="pb stack">
          <p>{feature} is planned for a later release.</p>
          <div className="row"><ButtonLink href="/home" variant="primary">Go to my home</ButtonLink></div>
        </div>
      </Panel>
    </div>
  );
}
