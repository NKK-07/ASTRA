"use client";
// An account with several memberships chooses which organisation to act for (docs/plan.md 5.1).
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSessionView } from "@/components/Guard";
import { Button, Head, LoadingScreen, Panel, usePageTitle } from "@/components/ui";
import { chooseOrganisation } from "@/lib/client/session";

const KIND_LABEL = { platform: "Platform", firm: "Firm", facility: "Facility" } as const;

export default function ChooseOrganisationPage() {
  usePageTitle("Choose organisation");
  const router = useRouter();
  const view = useSessionView();

  useEffect(() => {
    if (!view) router.replace("/sign-in?next=%2Fchoose-organisation");
    else if (view.mustChangePasscode) router.replace("/change-passcode");
  }, [view, router]);
  if (!view || view.mustChangePasscode) return <LoadingScreen />;

  return (
    <div className="stack">
      <Head title="Choose an organisation" sub={`${view.name}, you belong to more than one organisation. Choose the one to act for now.`} />
      <Panel>
        <ul className="pick-list">
          {view.memberships.map((m) => (
            <li key={m.orgId} className="li">
              <div className="x">
                <b>{m.orgName}</b>
                <span>{KIND_LABEL[m.orgKind]}{m.roleLabels.length ? ` · ${m.roleLabels.join(", ")}` : ""}</span>
              </div>
              <Button variant="primary" onClick={() => { void Promise.resolve(chooseOrganisation(m.orgId)).then((ok) => { if (ok) router.replace("/home"); }); }}>Continue</Button>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}
