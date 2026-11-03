"use client";
import type { ReactNode } from "react";
import DbGate from "@/components/DbGate";
import { RequireSession } from "@/components/Guard";

// Every console page waits for the database and the session before it renders (docs/plan.md 2.5 and 5.6).
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return (
    <DbGate>
      <RequireSession>{children}</RequireSession>
    </DbGate>
  );
}
