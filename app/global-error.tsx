"use client";
// Last resort: replaces the whole document when the root layout itself fails. It must render its own <html> and
// <body>. The same recovery screen as app/error.tsx.
import ErrorScreen from "@/components/ErrorScreen";
import "./globals.css";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <ErrorScreen error={error} reset={reset} />
      </body>
    </html>
  );
}
