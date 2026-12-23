#!/usr/bin/env node
// Verifies docs/claims.md: each row's source file exists and the line is in range (or, with `path:line#needle`, the line holds the
// needle), and each page anchor exists in dist/client (or, for SSR pages, `src:<file>#<needle>` is found in the file that renders it).
// Sibling-repo sources (../beautica-backend, ../beautica-mobile) MUST carry a needle; their line is skipped with a warning when the
// repo is absent. BACKEND_DIR / MOBILE_DIR move them. Parent-repo sources (../docs) are skipped the same way when ../docs is absent.
// No cited file may leave its root: the site, the sibling checkout or the parent docs/.
// Exit 1 on any broken row. Needs a prior `npm run build` for anchor checks (missing dist = error).
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ledger = join(root, "docs", "claims.md");
if (!existsSync(ledger)) {
  console.error("check-claims: docs/claims.md missing");
  process.exit(1);
}

const rows = readFileSync(ledger, "utf8")
  .split("\n")
  .filter((l) => l.startsWith("|") && !/^\|\s*(claim|-)/.test(l))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));

let failed = 0;
let skipped = 0;
const fail = (n, msg) => {
  failed++;
  console.error(`FAIL row ${n}: ${msg}`);
};

// Sibling checkouts: BACKEND_DIR / MOBILE_DIR (CI: ./beautica-*), else ../beautica-* (same rule as tests/helpers/backend.mjs).
// `marker` proves the checkout really happened; REQUIRE_BACKEND / REQUIRE_MOBILE=1 turns "absent" into a failure.
const siblings = Object.fromEntries(
  [["backend", "BACKEND", "src"], ["mobile", "MOBILE", "lib"]].map(([name, env, marker]) => {
    const dir = resolve(root, process.env[`${env}_DIR`] ?? `../beautica-${name}`);
    return [name, { dir, present: existsSync(join(dir, marker)), required: process.env[`REQUIRE_${env}`] === "1" }];
  }),
);

const parentDocs = resolve(root, "../docs");

const inside = (base, file) => {
  const rel = relative(base, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

function checkSource(n, path, line, needle) {
  // Classify the normalised form, so `./../beautica-x` or `a/../` spellings cannot dodge a rule.
  const norm = posix.normalize(path);
  const s = norm.match(/^\.\.\/beautica-(backend|mobile)\/(.+)$/);
  if (s && needle === undefined) fail(n, `sibling source needs a needle, \`path:line#needle\`: ${path}:${line}`);
  const repo = s && siblings[s[1]];
  const docs = norm.startsWith("../docs/");
  const base = repo ? repo.dir : docs ? parentDocs : root;
  const file = repo ? resolve(repo.dir, s[2]) : resolve(root, norm);
  if (isAbsolute(path) || !inside(base, file)) return fail(n, `source outside root: ${path}`);
  if (repo && !repo.present) {
    if (repo.required) return fail(n, `sibling repo required but absent: ${repo.dir}`);
    skipped++;
    console.warn(`warn row ${n}: sibling repo absent, source not checked (${path})`);
    return;
  }
  if (docs && !existsSync(parentDocs)) {
    skipped++;
    console.warn(`warn row ${n}: parent docs/ absent, source not checked (${path})`);
    return;
  }
  if (!existsSync(file)) return fail(n, `source file not found: ${path}`);
  const text = readFileSync(file, "utf8").split("\n");
  if (needle === undefined) {
    if (line < 1 || line > text.length) fail(n, `line ${line} out of range (file has ${text.length}): ${path}`);
    return;
  }
  if (text[line - 1]?.includes(needle)) return;
  const now = text.flatMap((t, i) => (t.includes(needle) ? [i + 1] : []));
  if (now.length) fail(n, `line ${line} lacks «${needle}», it now sits at line ${now.join(", ")}: repoint ${path}:${line}`);
  else fail(n, `fact changed — escalate: «${needle}» is nowhere in ${path} (do not repoint)`);
}

rows.forEach((cells, i) => {
  const n = i + 1;
  if (cells.length < 4) return fail(n, "expected 4 columns");
  const [claim, anchor, source] = cells;

  // `path:line`, or `path:line#needle` (the `src:<file>#<needle>` form of the anchors). The needle is mandatory for sibling sources.
  const m = source.match(/^`([^`#]+):(\d+)(?:#([^`]+))?`$/);
  if (!m) fail(n, `source must be \`path:line\` or \`path:line#needle\`: ${source}`);
  else checkSource(n, m[1], Number(m[2]), m[3]);
  // SSR pages (/book/{slug}) have no built HTML to hold an id: `src:<file>#<needle>` anchors the claim to the repo file that renders it,
  // which must exist and contain the needle verbatim (tests/claims-pins.test.mjs then compares the NUMBERS with the backend).
  const sa = anchor.match(/^src:([^#]+)#(.+)$/);
  if (sa) {
    const f = resolve(root, sa[1]);
    if (!inside(root, f)) return fail(n, `anchor file outside root: ${sa[1]}`);
    if (!existsSync(f)) return fail(n, `anchor file not found: ${sa[1]}`);
    if (!readFileSync(f, "utf8").includes(sa[2])) fail(n, `anchor text «${sa[2]}» not in ${sa[1]}`);
    return;
  }

  const a = anchor.match(/^([a-z0-9/-]+)#([A-Za-z0-9_-]+)$/);
  if (!a) return fail(n, `page anchor must be route#id: ${anchor}`);
  const html = join(root, "dist", "client", `${a[1]}.html`);
  if (!existsSync(html)) return fail(n, `built page not found: dist/client/${a[1]}.html (run npm run build)`);
  if (!readFileSync(html, "utf8").includes(`id="${a[2]}"`)) fail(n, `anchor #${a[2]} not in ${a[1]}.html (${claim.slice(0, 50)})`);
});

console.log(`check-claims: ${rows.length} rows, ${failed} broken, ${skipped} sibling-source checks skipped`);
process.exit(failed ? 1 : 0);
