// Pure query-string parsing, used by the useQuery hook (lib/client/query.ts) and testable without a browser.
// The first value wins when a name is repeated. Names such as "__proto__" are kept as plain data, never as keys of
// the result's prototype.

export type Query = Readonly<Record<string, string>>;

export function parseQuery(search: string | { forEach(cb: (value: string, key: string) => void): void }): Query {
  const out: Record<string, string> = Object.create(null);
  if (typeof search === "string") {
    const raw = search.startsWith("?") ? search.slice(1) : search;
    let params: URLSearchParams;
    try { params = new URLSearchParams(raw); } catch { return out; }
    params.forEach((v, k) => { if (!(k in out)) out[k] = v; });
    return out;
  }
  search.forEach((v, k) => { if (!(k in out)) out[k] = v; });
  return out;
}
