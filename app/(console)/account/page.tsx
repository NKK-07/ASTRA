"use client";
// Your account (docs/plan.md 6.1): name, email, the organisations you belong to, and a passcode change.
import ChangePasscodeForm from "@/components/ChangePasscodeForm";
import { useSessionView } from "@/components/Guard";
import Shell from "@/components/Shell";
import { Head, Panel } from "@/components/ui";
import Link from "next/link";

const KIND_LABEL = { platform: "Platform", firm: "Firm", facility: "Facility" } as const;

export default function AccountPage() {
  const view = useSessionView();
  return (
    <Shell title="Account">
      <Head title="Your account" />
      {view ? (
        <>
          <Panel title="Details">
            <dl className="kv pb">
              <dt>Name</dt><dd>{view.name}</dd>
              <dt>Email</dt><dd>{view.email}</dd>
            </dl>
          </Panel>
          <Panel title="Organisations" actions={view.memberships.length > 1 ? <Link href="/choose-organisation" className="btn">Switch organisation</Link> : undefined}>
            <ul className="pick-list">
              {view.memberships.map((m) => (
                <li key={m.orgId} className="li">
                  <div className="x">
                    <b>{m.orgName}{view.current?.orgId === m.orgId ? " (acting for now)" : ""}</b>
                    <span>{KIND_LABEL[m.orgKind]}{m.roleLabels.length ? ` · ${m.roleLabels.join(", ")}` : " · No active role"}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Change passcode">
            <div className="pb">
              <ChangePasscodeForm />
            </div>
          </Panel>
        </>
      ) : null}
    </Shell>
  );
}
