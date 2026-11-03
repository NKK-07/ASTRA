"use client";
// Sends the signed-in person to their own home (docs/plan.md 6.1). The console layout has already ensured
// a session, a chosen passcode and an organisation.
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSessionView } from "@/components/Guard";
import { LoadingScreen, usePageTitle } from "@/components/ui";
import { homePathFor } from "@/lib/domain/views/session";

export default function HomePage() {
  usePageTitle("Home");
  const router = useRouter();
  const view = useSessionView();
  const target = view ? homePathFor(view.current) : null;
  useEffect(() => { if (target) router.replace(target); }, [target, router]);
  return <LoadingScreen>Opening your home page…</LoadingScreen>;
}
