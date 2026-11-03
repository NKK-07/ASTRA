import Link from "next/link";
import { BrandLink, ProtoBanner, SkipLink } from "@/components/Shell";

// Rendered by Next for any unknown route (docs/plan.md 6.1). It sits outside both route groups, so it opens no
// database: a static page with the banner, the header and a way home.
export default function NotFound() {
  return (
    <>
      <SkipLink />
      <ProtoBanner />
      <header className="bar">
        <BrandLink />
      </header>
      <main id="main" tabIndex={-1} className="public-main">
        <div className="stack">
          <h1 className="h1">Page not found.</h1>
          <p>There is nothing at this address. It may not be part of this prototype yet.</p>
          <div className="row"><Link href="/home" className="btn p">Go to my home</Link></div>
        </div>
      </main>
    </>
  );
}
