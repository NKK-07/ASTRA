"use client";
// One application (docs/plan.md 6.5, M3-06). This page only decides who is looking: a member of the application's firm gets the
// firm workspace, reviewing staff of its facility get the staff workspace, anyone else gets the no-access panel, and an
// unknown id is the not-found page. Both workspaces read through views/application.ts.
import { notFound, useParams } from "next/navigation";
import { useMemo } from "react";
import { FirmWorkspace } from "@/components/FirmWorkspace";
import { NoAccess } from "@/components/Guard";
import Shell from "@/components/Shell";
import { StaffWorkspace } from "@/components/StaffWorkspace";
import { useApp } from "@/lib/client/store";
import { applicationRoute } from "@/lib/domain/views/inbox";

export default function ApplicationPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  const db = useApp((s) => s.db)!;
  const session = useApp((s) => s.session);
  const route = useMemo(() => applicationRoute(db, session, id), [db, session, id]);

  if (route.status === "not_found") notFound();
  const crumbs = [{ label: "Applications", href: "/applications" }, { label: id }];
  return (
    <Shell title={id} crumbs={crumbs}>
      {route.status === "no_access" ? <NoAccess /> : route.side === "firm" ? <FirmWorkspace applicationId={id} /> : <StaffWorkspace applicationId={id} />}
    </Shell>
  );
}
