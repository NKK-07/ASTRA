"use client";
// Forced (first sign-in of an account somebody else created) or voluntary passcode change (docs/plan.md 5.1).
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import ChangePasscodeForm from "@/components/ChangePasscodeForm";
import { useSessionView } from "@/components/Guard";
import { Head, LoadingScreen, Panel, usePageTitle } from "@/components/ui";
import { useApp } from "@/lib/client/store";

export default function ChangePasscodePage() {
  usePageTitle("Change passcode");
  const router = useRouter();
  const db = useApp((s) => s.db);
  const view = useSessionView();
  const account = db && view ? db.accounts.find((a) => a.id === view.accountId) : undefined;
  const creator = account?.createdBy ? db?.accounts.find((a) => a.id === account.createdBy) : undefined;
  const forced = !!view?.mustChangePasscode;

  useEffect(() => { if (!view) router.replace("/sign-in?next=%2Fchange-passcode"); }, [view, router]);
  if (!view) return <LoadingScreen />;

  return (
    <div className="stack">
      <Head title="Choose a new passcode" sub={forced ? `${creator?.name ?? "Someone"} created this account for you. Choose a passcode only you know.` : undefined} />
      <Panel>
        <div className="pb">
          <ChangePasscodeForm onDone={() => router.replace("/home")} />
        </div>
      </Panel>
    </div>
  );
}
