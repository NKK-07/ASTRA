import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { homePathFor, type MembershipView } from "@/lib/domain/views/session";

const ROOT = path.resolve(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|css|json|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

const sourceFiles = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
const rel = (p: string) => path.relative(ROOT, p).replace(/\\/g, "/");

// Case-sensitive, word-bounded identifiers that belonged to the removed demo, persona and seed code.
const BANNED: RegExp[] = [
  /Ananya/, /SkyVeer/, /Itarsi/, /LM-7/, /LM7/, /dtis-kanpur/,
  /\bPEOPLE\b/, /\bFIRMS\b/, /\bFACILITIES\b/,
  /APPLICANT_FIRM/, /OPERATOR_FACILITY/, /RANGE_FACILITY/, /DEMO_TODAY/, /otherRangeDemand/, /setRole/,
  /data\/seed/, /seed-files/, /seed-seals/, /seal-seed/,
  /SOP §/, /Reopen \(demo\)/, /Reset demo data/,
  /\bdemo\b/i
];

describe("hygiene: no demo data or persona code", () => {
  it("finds source files to scan", () => {
    expect(sourceFiles.length).toBeGreaterThan(0);
  });

  // The brief says no demo data anywhere: tests/ (except this file, which names the banned words) and public/ too.
  const scanned = [
    ...sourceFiles,
    ...walk(path.join(ROOT, "tests")).filter((f) => rel(f) !== "tests/hygiene.test.ts"),
    ...(fs.existsSync(path.join(ROOT, "public")) ? fs.readdirSync(path.join(ROOT, "public"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? (e as unknown as { path: string }).path, e.name)) : [])
  ];

  it("scans tests/ and public/ as well as app/, components/ and lib/", () => {
    expect(scanned.some((f) => rel(f).startsWith("tests/") && rel(f) !== "tests/hygiene.test.ts")).toBe(true);
    expect(scanned.some((f) => rel(f).startsWith("public/"))).toBe(true);
    expect(scanned.map(rel)).not.toContain("tests/hygiene.test.ts");
  });

  it("contains none of the banned demo identifiers", () => {
    const hits: string[] = [];
    for (const f of scanned) {
      const text = fs.readFileSync(f, "utf8");
      for (const re of BANNED) if (re.test(text)) hits.push(`${rel(f)}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it("has no lib/data directory and no seed scripts", () => {
    expect(fs.existsSync(path.join(ROOT, "lib", "data"))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "scripts", "seal-seed.mjs"))).toBe(false);
  });
});

describe("hygiene: imports resolve", () => {
  const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
  const EXTS = ["", ".ts", ".tsx", ".json", ".css", ".mjs", "/index.ts", "/index.tsx"];

  function resolves(spec: string, fromFile: string): boolean {
    let base: string;
    if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
    else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
    else return true; // package import
    return EXTS.some((x) => fs.existsSync(base + x) && fs.statSync(base + x).isFile());
  }

  it("has no import of a path that does not exist", () => {
    const files = [...sourceFiles, ...walk(path.join(ROOT, "tests"))].filter((f) => /\.(ts|tsx)$/.test(f));
    const missing: string[] = [];
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      for (const m of text.matchAll(IMPORT_RE)) {
        const spec = m[1] ?? m[2] ?? m[3];
        if (spec && !resolves(spec, f)) missing.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

// ---------- M1-16: architecture rules (docs/plan.md rules 0.2, 0.6, 0.8, ENG-26) ----------

/** Removes comments so a rule can be written in prose ("never useSearchParams") without tripping its own scan. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[\s;,{}()])\/\/.*$/, "$1"))
    .join("\n");
}

const IMPORT_SPECS = /(?:import|export)\s[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
const specsOf = (text: string): string[] => [...stripComments(text).matchAll(IMPORT_SPECS)].map((m) => m[1] ?? m[2] ?? m[3]).filter(Boolean);
const filesUnder = (dir: string, test: RegExp = /\.(ts|tsx)$/) => walk(path.join(ROOT, dir)).filter((f) => test.test(f));
const isPackage = (spec: string, name: string) => spec === name || spec.startsWith(`${name}/`);

describe("hygiene: query strings and storage", () => {
  // B1 (docs/review-m1.md): a prerendered page's `searchParams` prop is frozen at build time and always empty in the
  // production build, so pages read the live URL with useQuery (lib/client/query.ts) instead.
  it("never declares or reads the searchParams prop in any app/**/page.tsx", () => {
    const hits = filesUnder("app", /page\.tsx$/).filter((f) => /\bsearchParams\b/.test(stripComments(fs.readFileSync(f, "utf8")))).map(rel);
    expect(hits).toEqual([]);
  });

  it("calls useSearchParams only inside lib/client/query.ts", () => {
    const hits = [...filesUnder("app"), ...filesUnder("components"), ...filesUnder("lib")]
      .filter((f) => rel(f) !== "lib/client/query.ts")
      .filter((f) => /\buseSearchParams\b/.test(stripComments(fs.readFileSync(f, "utf8"))))
      .map(rel);
    expect(hits).toEqual([]);
    expect(stripComments(fs.readFileSync(path.join(ROOT, "lib/client/query.ts"), "utf8"))).toMatch(/\buseSearchParams\b/);
  });

  it("wraps every page in a Suspense boundary (DbGate), because useQuery needs one", () => {
    const gate = stripComments(fs.readFileSync(path.join(ROOT, "components/DbGate.tsx"), "utf8"));
    expect(gate).toMatch(/<Suspense\b[\s\S]*\{children\}[\s\S]*<\/Suspense>/);
    for (const layout of ["app/(console)/layout.tsx", "app/(public)/layout.tsx"]) {
      expect(fs.readFileSync(path.join(ROOT, layout), "utf8"), layout).toMatch(/<DbGate>/);
    }
  });

  it("has a real page at the home of every platform role, so /home never ends on the 404 page (NIT 9)", () => {
    for (const roles of [["platform_admin"], ["mod_oversight"], ["platform_admin", "mod_oversight"]] as const) {
      const target = homePathFor({ orgKind: "platform", roles: [...roles] } as unknown as MembershipView);
      const page = path.join(ROOT, "app", "(console)", ...target.split("/").filter(Boolean), "page.tsx");
      expect(fs.existsSync(page), `${roles.join("+")} -> ${target}`).toBe(true);
    }
    const ministry = fs.readFileSync(path.join(ROOT, "app/(console)/ministry/page.tsx"), "utf8");
    expect(ministry).toMatch(/No data yet/); // M2-04: the page-level state until a proof range has a window
  });

  it("gives the organisation switcher a per-instance id (it is rendered twice at once)", () => {
    const shell = stripComments(fs.readFileSync(path.join(ROOT, "components/Shell.tsx"), "utf8"));
    expect(shell).not.toMatch(/id="org-switch-select"/);
    expect(shell).toMatch(/useId\(\)/);
  });

  it("begins every app/**/page.tsx with \"use client\"", () => {
    const pages = filesUnder("app", /page\.tsx$/);
    expect(pages.length).toBeGreaterThan(0);
    const bad = pages.filter((f) => !/^\s*(["'])use client\1/.test(fs.readFileSync(f, "utf8"))).map(rel);
    expect(bad).toEqual([]);
  });

  it("reads no collection that has a view directly from app/ or components/", () => {
    const re = /\bdb\.(applications|slotRequests|audit|accessLog|docRequests|records|firmDocuments)\b/;
    const hits = [...filesUnder("app"), ...filesUnder("components")].filter((f) => re.test(stripComments(fs.readFileSync(f, "utf8")))).map(rel);
    expect(hits).toEqual([]);
  });
});

describe("hygiene: import layering", () => {
  const FRAMEWORKS = ["react", "react-dom", "next", "zustand", "idb", "immer"];

  it("keeps lib/core free of lib/domain, frameworks and lib/client", () => {
    const hits: string[] = [];
    for (const f of filesUnder("lib/core")) {
      for (const spec of specsOf(fs.readFileSync(f, "utf8"))) {
        const bad =
          /(^|\/)domain(\/|$)/.test(spec) || /(^|\/)client(\/|$)/.test(spec) || /(^|\/)server(\/|$)/.test(spec) ||
          FRAMEWORKS.some((p) => isPackage(spec, p));
        if (bad) hits.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("keeps lib/domain free of frameworks and lib/client", () => {
    const hits: string[] = [];
    for (const f of filesUnder("lib/domain")) {
      for (const spec of specsOf(fs.readFileSync(f, "utf8"))) {
        const bad = /(^|\/)client(\/|$)/.test(spec) || /(^|\/)server(\/|$)/.test(spec) || FRAMEWORKS.some((p) => isPackage(spec, p));
        if (bad) hits.push(`${rel(f)} -> ${spec}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("imports nothing whose path mentions seed or lib/data", () => {
    const hits: string[] = [];
    for (const f of [...sourceFiles, ...walk(path.join(ROOT, "tests"))].filter((x) => /\.(ts|tsx)$/.test(x))) {
      if (rel(f) === "tests/hygiene.test.ts") continue;
      for (const spec of specsOf(fs.readFileSync(f, "utf8"))) if (/seed/i.test(spec) || /lib\/data/.test(spec)) hits.push(`${rel(f)} -> ${spec}`);
    }
    expect(hits).toEqual([]);
  });
});

describe("hygiene: deleted modules stay deleted", () => {
  const DELETED_FILES = [
    "lib/store.ts", "lib/types.ts", "lib/i18n.ts", "lib/i18n-hi.ts", "lib/nav.ts", "lib/select.ts", "lib/useHydrated.ts",
    "lib/core/match.ts", "components/Journey.tsx", "components/reasons.ts",
    "scripts/i18n-missing.json", "scripts/seal-seed.mjs", "tests/core.test.ts", "tests/i18n-keys.test.ts",
    "app/page.tsx", "app/api/v1/eligibility"
  ];
  // Retired console routes. They are redirected in next.config.mjs, so no page may exist at these paths.
  const RETIRED_ROUTES = ["qa", "buyer", "programme", "order", "book", "evidence", "find", "apply", "check", "operator", "range", "record"];
  const DELETED_IMPORTS = [
    /^@\/lib\/(store|types|i18n|i18n-hi|nav|select|useHydrated)$/, /^@\/lib\/core\/match$/,
    /^@\/components\/(Journey|reasons)$/
  ];

  it("has none of the deleted files or retired route folders", () => {
    const present = DELETED_FILES.filter((p) => fs.existsSync(path.join(ROOT, p)));
    const routes = RETIRED_ROUTES.filter((r) => fs.existsSync(path.join(ROOT, "app", "(console)", r)) || fs.existsSync(path.join(ROOT, "app", "(public)", r)));
    expect([...present, ...routes]).toEqual([]);
  });

  it("imports none of them", () => {
    const hits: string[] = [];
    for (const f of [...sourceFiles, ...walk(path.join(ROOT, "tests"))].filter((x) => /\.(ts|tsx)$/.test(x))) {
      for (const spec of specsOf(fs.readFileSync(f, "utf8"))) if (DELETED_IMPORTS.some((re) => re.test(spec))) hits.push(`${rel(f)} -> ${spec}`);
    }
    expect(hits).toEqual([]);
  });

  it("redirects every retired route in next.config.mjs", () => {
    const cfg = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8");
    for (const r of RETIRED_ROUTES) expect(cfg, r).toMatch(new RegExp(`source: "/${r}("|/)`));
    expect(cfg).toContain("/later?feature=qa");
  });
});
