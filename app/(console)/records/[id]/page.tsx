"use client";
// One trial record (docs/plan.md 6.5, M4-09).
import { useParams } from "next/navigation";
import { RecordView } from "@/components/RecordView";
import Shell from "@/components/Shell";

export default function RecordPageRoute() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  return (
    <Shell title={id || "Trial record"} crumbs={[{ label: "Trial records", href: "/records" }, { label: id }]}>
      <RecordView recordId={id} />
    </Shell>
  );
}
