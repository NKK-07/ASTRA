"use client";
// Catches any error thrown while a page renders (docs/plan.md 6.1; review S5). The layout stays, so the banner and
// the way out remain visible.
import ErrorScreen from "@/components/ErrorScreen";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen error={error} reset={reset} />;
}
