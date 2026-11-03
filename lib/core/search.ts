// Searching the facility directory (docs/plan.md M2-15). Pure: no database, no browser.
// Every word of the query must be found somewhere in a facility (its name, its tests, their standards, its owner, its place or
// its description); facilities that match in their name or a test come first. Filters narrow the list before the words do.
import { looseKey, norm } from "./norm";

export interface SearchableFacility {
  id: string;
  name: string;
  /** Label of the owning body, for example “DRDO”. */
  owningBody: string;
  /** Id of the owning body, for example “DRDO” or “IAF”; used by the filter. */
  owningBodyId: string;
  /** Label of the kind, for example “Proof range”. */
  kind: string;
  /** Id of the kind, for example “proof_range”; used by the filter. */
  kindId: string;
  city: string;
  state: string;
  description: string;
  tests: { name: string; family: string; standards: string[] }[];
}

export interface SearchFilters {
  kind?: string;
  owningBody?: string;
  /** A test family, compared after norm(). */
  family?: string;
}

export const MATCH_NAME = 10;
export const MATCH_TEST = 6;
export const MATCH_STANDARD = 4;
export const MATCH_PLACE = 3;
export const MATCH_DESCRIPTION = 1;

/** True when `token` is inside `hay`; a longer token also matches ignoring spaces and hyphens (“155mm” finds “155 mm”). */
function contains(hay: string, token: string): boolean {
  if (hay.includes(token)) return true;
  const loose = looseKey(token);
  return loose.length >= 3 && looseKey(hay).includes(loose);
}

/** The best weight at which one word matches the facility, or 0 when it matches nothing. */
function weightOf(f: SearchableFacility, token: string): number {
  if (contains(norm(f.name), token)) return MATCH_NAME;
  if (f.tests.some((t) => contains(norm(t.name), token) || contains(norm(t.family), token))) return MATCH_TEST;
  if (f.tests.some((t) => t.standards.some((s) => contains(norm(s), token)))) return MATCH_STANDARD;
  if ([f.owningBody, f.kind, f.city, f.state].some((x) => contains(norm(x), token))) return MATCH_PLACE;
  if (contains(norm(f.description), token)) return MATCH_DESCRIPTION;
  return 0;
}

/** The facilities that pass the filters, whatever the words. */
export function filterFacilities<T extends SearchableFacility>(items: T[], filters: SearchFilters = {}): T[] {
  const family = norm(filters.family ?? "");
  return items.filter((f) =>
    (!filters.kind || f.kindId === filters.kind) &&
    (!filters.owningBody || f.owningBodyId === filters.owningBody) &&
    (!family || f.tests.some((t) => norm(t.family) === family))
  );
}

/** Filters, then keeps the facilities every word of `query` matches, best match first, ties by name. An empty query keeps them all, by name. */
export function searchFacilities<T extends SearchableFacility>(items: T[], query: string, filters: SearchFilters = {}): T[] {
  const tokens = norm(query).split(" ").filter(Boolean);
  const scored: { f: T; score: number }[] = [];
  for (const f of filterFacilities(items, filters)) {
    let score = 0;
    let all = true;
    for (const t of tokens) {
      const w = weightOf(f, t);
      if (w === 0) { all = false; break; }
      score += w;
    }
    if (all) scored.push({ f, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.f.name.localeCompare(b.f.name) || a.f.id.localeCompare(b.f.id)).map((x) => x.f);
}
