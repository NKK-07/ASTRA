import Link from "next/link";
import type { ReactNode } from "react";
import DbGate from "@/components/DbGate";
import { BrandLink, ProtoBanner, SkipLink } from "@/components/Shell";

// Public pages: prototype banner, a simple header and no rail. The database still opens first (the landing page
// needs to know whether the platform has been set up).
export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SkipLink />
      <ProtoBanner />
      <header className="bar">
        <BrandLink />
        <div className="sp" />
        <nav aria-label="Main" className="public-nav">
          <Link href="/story">Story</Link>
          <Link href="/sign-in">Sign in</Link>
          <Link href="/guide">Guide</Link>
          <Link href="/verify">Verify a record</Link>
        </nav>
      </header>
      <main id="main" tabIndex={-1} className="public-main">
        <DbGate>{children}</DbGate>
      </main>
    </>
  );
}
