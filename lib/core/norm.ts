// Text normalisation shared by conditions, test families and the batching lists. Pure.

/** Trim, lower-case and collapse runs of whitespace to one space. "  Rocket  Motor " -> "rocket motor". */
export function norm(s: string): string {
  return String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * A looser key for catching near-duplicates in a controlled list: like norm(), then with spaces, hyphens and
 * underscores removed, so "155 mm", "155mm" and "155-MM" are the same item. Dots and digits stay, so "5.56" and "556" differ.
 */
export function looseKey(s: string): string {
  return norm(s).replace(/[\s\-_]+/g, "");
}

/** Collapses internal whitespace and trims, keeping the case the person typed. */
export function tidy(s: string): string {
  return String(s ?? "").trim().replace(/\s+/g, " ");
}
