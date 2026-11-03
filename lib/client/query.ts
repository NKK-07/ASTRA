"use client";
// The one way a page reads its query string (docs/plan.md rule 0.3).
//
// Pages in this app are prerendered, and a prerendered route's `searchParams` prop is frozen at build time: it is
// always empty in the production build. So no page declares a `searchParams` prop. `useQuery` reads the live URL on
// the client instead. It must run under a <Suspense> boundary (components/DbGate.tsx provides one around every page),
// and it is the only file allowed to call useSearchParams (tests/hygiene.test.ts).
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { parseQuery, type Query } from "@/lib/core/query";

/** The current query string as a plain object (first value per name). Re-renders when the URL changes. */
export function useQuery(): Query {
  const sp = useSearchParams();
  const text = sp ? sp.toString() : "";
  return useMemo(() => parseQuery(text), [text]);
}
