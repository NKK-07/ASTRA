"use client";
// Find a facility (docs/plan.md 6.1 "/facilities", M2-15). Verified facilities with at least one active test, searched by
// test, standard, owner or place. The search and filters live in the address (?q=&kind=&body=&family=), so a result list
// can be bookmarked or sent to a colleague.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Shell from "@/components/Shell";
import { Button, EmptyState, Head, Input, Panel, Select, Tag } from "@/components/ui";
import { useQuery } from "@/lib/client/query";
import { useApp } from "@/lib/client/store";
import { searchFacilities } from "@/lib/core/search";
import { directoryEntries, filterOptions } from "@/lib/domain/views/directory";

const MAX_QUERY = 100;

function href(q: string, kind: string, body: string, family: string): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set("q", q.trim());
  if (kind) p.set("kind", kind);
  if (body) p.set("body", body);
  if (family) p.set("family", family);
  const s = p.toString();
  return s ? `/facilities?${s}` : "/facilities";
}

export default function FacilitiesPage() {
  const router = useRouter();
  const query = useQuery();
  const db = useApp((s) => s.db)!;
  const entries = useMemo(() => directoryEntries(db), [db]);
  const options = useMemo(() => filterOptions(entries), [entries]);

  const q = (query.q ?? "").slice(0, MAX_QUERY);
  // A filter that names something no listed facility has (a stale link) is ignored rather than emptying the list.
  const kind = options.kinds.some((k) => k.id === query.kind) ? query.kind! : "";
  const body = options.owningBodies.some((b) => b.id === query.body) ? query.body! : "";
  const family = options.families.includes(query.family ?? "") ? query.family! : "";
  const [text, setText] = useState(q);
  // The address is the source of truth; it is empty on the first render, so follow it once it is read (and when someone goes back).
  useEffect(() => { setText(q); }, [q]);

  const results = useMemo(() => searchFacilities(entries, q, { kind, owningBody: body, family }), [entries, q, kind, body, family]);
  const searching = !!(q.trim() || kind || body || family);

  const go = (next: { q?: string; kind?: string; body?: string; family?: string }) =>
    router.replace(href(next.q ?? q, next.kind ?? kind, next.body ?? body, next.family ?? family), { scroll: false });
  const submit = (e: FormEvent) => { e.preventDefault(); go({ q: text }); };

  return (
    <Shell title="Find a facility">
      <Head title="Find a facility" sub="Verified facilities that have defined at least one test. Open one to see what it runs, what it needs from you and who to contact." />
      {entries.length === 0 ? (
        <Panel>
          <EmptyState title="No verified facilities with tests yet">Facilities appear here after a platform admin verifies them and they define at least one test.</EmptyState>
        </Panel>
      ) : (
        <>
          <Panel title="Search">
            <form className="pb stack" role="search" onSubmit={submit}>
              <Input label="Test, standard, facility, owner or place" required={false} type="search" value={text} maxLength={MAX_QUERY}
                onChange={(e) => setText(e.target.value)} hint="Every word you type must match. For example: static firing, or proof range odisha." />
              <div className="row">
                <Select label="Kind" required={false} value={kind} onChange={(e) => go({ kind: e.target.value })}>
                  <option value="">Any kind</option>
                  {options.kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </Select>
                <Select label="Owner" required={false} value={body} onChange={(e) => go({ body: e.target.value })}>
                  <option value="">Any owner</option>
                  {options.owningBodies.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </Select>
                <Select label="Test family" required={false} value={family} onChange={(e) => go({ family: e.target.value })}>
                  <option value="">Any family</option>
                  {options.families.map((f) => <option key={f} value={f}>{f}</option>)}
                </Select>
              </div>
              <div className="row">
                <Button type="submit" variant="primary">Search</Button>
                {searching ? <Link href="/facilities" className="btn" onClick={() => setText("")}>Clear search</Link> : null}
              </div>
            </form>
          </Panel>

          <Panel title="Facilities" meta={`${results.length} of ${entries.length}`}>
            {results.length === 0 ? (
              <EmptyState title={q.trim() ? `No facility runs a test matching “${q.trim()}”.` : "No facility matches these filters."}>
                Try fewer words, or clear the filters.
              </EmptyState>
            ) : (
              <ul className="plain-rows" aria-live="polite">
                {results.map((f) => (
                  <li key={f.id} className="li">
                    <div className="x">
                      <b><Link href={`/facilities/${f.id}`}>{f.name}</Link></b>{" "}
                      <Tag>{f.kind}</Tag>
                      <p className="small muted">{f.owningBody} · {f.city}, {f.state}</p>
                      <p className="small">Tests: {f.testNames.join(", ")}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </Shell>
  );
}
