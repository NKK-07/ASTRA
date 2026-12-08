"use client";
// A public Trial Passport (pipeline, phase 1). Readable signed out; the firm decides what is published.
import { useParams } from "next/navigation";
import PassportView from "@/components/PassportView";

export default function PassportPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params?.id ?? "");
  return <PassportView recordId={id} />;
}
