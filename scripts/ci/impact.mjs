// CI impact selection (pass 2): which heavy jobs, which Lighthouse URLs and which e2e area a diff can affect. Pure logic, no CI env: imported by
// scripts/ci/classify-changes.mjs (the `changes` job) and by tests/ci-changes.test.mjs. All file access goes through a `ctx` object so the walker
// is unit-testable on fixtures; `fsContext(root)` is the real one.
//
// Deny by default: a path no rule knows, a src file no page imports, a deleted src file, an unparseable uk.json -> everything runs.
// Per changed file the FIRST matching rule wins; the effects of all files are unioned.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, posix } from "node:path";

/** Files that cannot change dist/ or a test result of the heavy jobs: root *.md, docs/** (except docs/claims.md), LICENSE, .gitignore, .github/ISSUE_TEMPLATE/**, .claude/**. */
export const ALLOW_EXACT = Object.freeze(["LICENSE", ".gitignore"]);
export const ALLOW_PREFIXES = Object.freeze(["docs/", ".github/ISSUE_TEMPLATE/", ".claude/"]);
/** Carved out of an allowed prefix: read by a heavy spec (tests/booking-lib.test.mjs), so a change to it must run the heavy jobs. */
export const ALLOW_DENY = Object.freeze(["docs/claims.md"]);

export function isAllowListed(path) {
  if (typeof path !== "string" || path === "") return false;
  if (/[\\\0\n\r]/.test(path) || path.startsWith("/")) return false;
  const parts = path.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return false; // traversal or odd spelling: never skip on a doubt
  if (ALLOW_DENY.includes(path)) return false;
  if (parts.length === 1) return ALLOW_EXACT.includes(path) || /^[^/]+\.md$/.test(path);
  return ALLOW_PREFIXES.some((p) => path.startsWith(p));
}

/** Booking-area spec files (skipped from the `npm test` pool when only non-booking pages changed). `book-webotp-guards` stays in the pool: it guards a shared script. */
export const E2E_EXCLUDE = "^(?!book-webotp-guards)(book|booking|review|guest-cancel|otp|reminder|service|ssr-html|api-ics|contract-booking)[-.]";

/** Specs that only exercise the booking pages: a change to one runs the `e2e_booking` job only. */
const BOOKING_SPECS = new Set(["book-salon-wizard.test.mjs", "review-page.test.mjs", "book-axe.test.mjs"]);

const SITE_ONLY_EXACT = new Set([
  "scripts/ci/classify-changes.mjs", "scripts/ci/gate.mjs", "scripts/ci/impact.mjs", ".github/dependabot.yml",
  ".github/workflows/gitleaks.yml", ".github/workflows/promotion-source.yml", ".github/workflows/post-deploy-smoke.yml", "lychee.toml", ".htmlvalidate.json",
  "scripts/check-tokens.mjs", "scripts/check-claims.mjs", "scripts/check-no-todo-owner.mjs", "scripts/list-not-live.mjs", "scripts/generate-assets.mjs",
]);
/** The daily check and what it loads: tests/booking-pages.test.mjs (e2e job) runs the smoke-page.sh function only, on a page of our Worker; a change of either file starts that job. */
const SMOKE_FILES = new Set(["scripts/ci/smoke.sh", "scripts/ci/smoke-page.sh"]);
const GLOBAL_EXACT = new Set([
  "package.json", "package-lock.json", ".nvmrc", "astro.config.mjs", "wrangler.jsonc", "tsconfig.json", ".github/workflows/ci.yml", "src/middleware.ts",
  "src/content.config.ts", "src/content/content.config.ts", "scripts/subset-fonts.mjs",
]);

const posixPath = (p) => p.split("\\").join("/");

/** Real file access: head tree from `root`, base blobs through `readBase(path)` (null when absent). */
export function fsContext(root, { readBase = () => null } = {}) {
  const read = (p) => {
    try {
      return readFileSync(join(root, p), "utf8");
    } catch {
      return null;
    }
  };
  const list = (dir) => {
    const out = [];
    const walk = (rel) => {
      let names;
      try {
        names = readdirSync(join(root, rel));
      } catch {
        return;
      }
      for (const n of names) {
        if (n === "node_modules") continue;
        const r = posix.join(rel, n);
        if (statSync(join(root, r)).isDirectory()) walk(r);
        else out.push(r);
      }
    };
    walk(dir);
    return out;
  };
  return { read, list, readBase };
}

/** The full plan: every heavy job, every URL, the admin gate. */
export function fullPlan() {
  return { e2e: true, e2eAll: true, booking: true, urlsAll: true, urls: new Set(), admin: true };
}
const emptyPlan = () => ({ e2e: false, e2eAll: false, booking: false, urlsAll: false, urls: new Set(), admin: false });

/** Plan -> the `changes` job outputs (booleans / strings). `allUrls` = every URL path of lighthouserc.json (to normalise "every URL" to `all`). */
export function toOutputs(plan, allUrls = []) {
  let lh_urls;
  if (plan.urlsAll || (allUrls.length > 0 && plan.urls.size >= allUrls.length && allUrls.every((u) => plan.urls.has(u)))) lh_urls = "all";
  else lh_urls = plan.urls.size === 0 ? "none" : [...plan.urls].sort().join(" ");
  const run_e2e = plan.e2e;
  const e2e_scope = run_e2e && !plan.e2eAll ? "pages" : "all";
  const run_lighthouse = lh_urls !== "none" || plan.admin;
  const narrowed = !run_e2e || !plan.booking || !run_lighthouse || e2e_scope !== "all" || lh_urls !== "all" || !plan.admin;
  return {
    run_e2e,
    run_e2e_booking: plan.booking,
    run_lighthouse,
    e2e_scope,
    lh_urls,
    lh_admin: plan.admin,
    e2e_exclude: e2e_scope === "pages" ? E2E_EXCLUDE : "",
    narrowed,
  };
}

// ---------------------------------------------------------------- the src import graph

const CODE_EXT = /\.(astro|ts|mjs|js|css)$/;
const RESOLVE_EXT = [".astro", ".ts", ".mjs", ".js", ".css", ".json"];
const UK_JSON = "src/i18n/uk.json";
const MIDDLEWARE = "src/middleware.ts";

/** A source file above this size is not scanned: its imports are unknown, so the graph is unusable and every src change runs everything (fail closed). */
export const MAX_SOURCE_BYTES = 512 * 1024;

/**
 * Every scan below is linear in the text: either a regex with bounded classes/quantifiers (no nested or overlapping ones), or a token scan that jumps PAST
 * the span it just read (so a hostile `import import import ...` is not rescanned from every start). No regex is applied to an unbounded span.
 */
function scanSpans(text, tokenRe, onSpan) {
  const stop = /['"`;]/g;
  let pos = 0;
  while (pos < text.length) {
    tokenRe.lastIndex = pos;
    const m = tokenRe.exec(text);
    if (!m) return;
    const from = m.index + m[0].length;
    stop.lastIndex = from;
    const t = stop.exec(text);
    const end = t ? t.index : text.length;
    let spec = null;
    let next = end + 1;
    if (t && t[0] !== ";") {
      const close = text.indexOf(t[0], end + 1);
      if (close !== -1) { spec = text.slice(end + 1, close); next = close + 1; }
    }
    onSpan({ start: m.index, head: text.slice(from, end), terminator: t ? t[0] : "", spec });
    pos = Math.max(next, from);
  }
}

/** parseRefs plus `unparsed` (null, or the reason string): the file is not understood (oversize, or an import statement/dynamic import whose specifier is not a string literal). */
export function parseRefsInfo(path, text) {
  const refs = new Set();
  let unparsed = null; // null, or the reason the file is not understood
  const add = (s) => {
    if (typeof s !== "string") return;
    const q = s.search(/[?#]/);
    const spec = q === -1 ? s : s.slice(0, q);
    if (spec.startsWith("./") || spec.startsWith("../")) refs.add(spec);
  };
  if (text.length > MAX_SOURCE_BYTES) return { refs, unparsed: "oversize" };
  const isCss = path.endsWith(".css");
  // import x from "a" / import "a" / import("a") / multi-line lists of any length. `import.meta` is not an import.
  // Only something that LOOKS like an import counts as "not understood" (prose in a comment, `import it.`, must not): `import(`, `import {`, `import *`, `import x from|,`.
  const importLike = /^(?:\(\s*[^\s)]|\s*[{*]|\s+[\w$]+\s*(?:,|from\b))/;
  scanSpans(text, /\bimport\b(?!\.)/g, ({ head, spec }) => {
    const like = !isCss && importLike.test(head.slice(0, 80));
    if (like && head[0] === "(") unparsed = "dynamic import(variable)"; // import(variable): the literal found later belongs to something else
    else if (spec !== null && !isCss && spec.includes("${") && (like || head[0] === "(")) unparsed = "template-literal import"; // import(`./x/${y}`): not a static path
    else if (spec !== null) add(spec);
    else if (like) unparsed = "import without a string literal"; // an import-looking token with no string literal before `;`/EOF: import(variable), a statement cut short ...
  });
  scanSpans(text, /\bexport\b/g, ({ head, spec }) => {
    if (spec !== null && /\bfrom\s*$/.test(head.slice(-40))) add(spec);
    else if (spec === null && /\bfrom\s*$/.test(head.slice(-40))) unparsed = "export from without a string literal"; // `export {..} from` with no literal
  });
  scanSpans(text, /<script\b/g, ({ start }) => {
    const win = text.slice(start, start + 500); // bounded window: no unbounded indexOf per token
    const gt = win.indexOf(">");
    const tag = gt === -1 ? win : win.slice(0, gt);
    const m = /\ssrc=["']([^"']{1,500})["']/.exec(tag);
    if (m) add(m[1]);
  });
  if (isCss) {
    for (const m of text.matchAll(/@import\s{1,20}(?:url\()?["']([^"']{1,500})["']/g)) add(m[1]);
    for (const m of text.matchAll(/url\(\s{0,20}["']?([^"')\s]{1,300})["']?\s{0,20}\)/g)) add(m[1]);
  }
  if (path.endsWith(".astro")) for (const m of text.matchAll(/\b(?:src|href)=["'](\.{1,2}\/[^"']{1,500})["']/g)) add(m[1]);
  return { refs, unparsed };
}

/** Specifiers a source text pulls in: import ... from, bare import, export ... from, import(), <script src>, CSS @import / url(), relative src/href. */
export const parseRefs = (path, text) => parseRefsInfo(path, text).refs;

/** { files, importers (file -> Set of files importing it), texts } of the head src tree. */
export function buildGraph(ctx) {
  const files = new Set(ctx.list("src").map(posixPath));
  const importers = new Map();
  const texts = new Map();
  const unparsed = new Map(); // path -> reason; files whose imports are unknown (oversize, import(variable) ...): any src change then runs everything
  for (const f of files) {
    if (!CODE_EXT.test(f) && !f.endsWith(".json")) continue;
    const text = ctx.read(f);
    if (text === null) continue;
    texts.set(f, text);
    if (!CODE_EXT.test(f) || f === UK_JSON) continue;
    // A Worker route that serves a static shell by URL (assets.fetch("/l/cancel")) depends on that page as if it imported it.
    for (const m of text.matchAll(/["'`]\/l\/([\w-]{1,100})["'`]/g)) {
      const shell = `src/pages/l/${m[1]}.astro`;
      if (files.has(shell) && shell !== f) (importers.get(shell) ?? importers.set(shell, new Set()).get(shell)).add(f);
    }
    const info = parseRefsInfo(f, text);
    if (info.unparsed) unparsed.set(f, info.unparsed);
    for (const spec of info.refs) {
      const base = posix.normalize(posix.join(posix.dirname(f), spec));
      const target = [base, ...RESOLVE_EXT.map((e) => base + e), ...RESOLVE_EXT.map((e) => posix.join(base, "index" + e))].find((c) => files.has(c));
      if (!target || target === UK_JSON || target === f) continue;
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(f);
    }
  }
  return { files, importers, texts, unparsed };
}

/** What a page file under src/pages stands for: booking / admin / the Lighthouse URL paths it renders (from lighthouserc.json) / just a page. */
export function pageInfo(file, urlPaths) {
  if (!file.startsWith("src/pages/")) return null;
  const rel = file.slice("src/pages/".length);
  const route = rel.replace(/\.(astro|ts|mjs|js)$/, "").split("/").map((seg) => {
    if (/^\[\.\.\.\w+\]$/.test(seg)) return ".+";
    if (/^\[\w+\]$/.test(seg)) return "[^/]+";
    return seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  });
  const re = new RegExp("^/" + route.join("/") + "$");
  return {
    booking: /^(book|c|r|book-steps)\//.test(rel) || rel === "api/ics.ts",
    admin: rel.startsWith("admin/"),
    urls: urlPaths.filter((u) => re.test(u.replace(/\.html$/, ""))),
  };
}

/** Pages (src/pages files) that reach `seed`: the file itself when it is one, else everything that imports it, transitively. */
export function reachedPages(graph, seed) {
  // src/middleware.ts runs on every route: reaching it counts as an entry (the caller treats it as global).
  const seen = new Set([seed]);
  const queue = [seed];
  const pages = [];
  while (queue.length) {
    const f = queue.pop();
    if (f.startsWith("src/pages/") || f === MIDDLEWARE) pages.push(f);
    for (const imp of graph.importers.get(f) ?? []) if (!seen.has(imp)) (seen.add(imp), queue.push(imp));
  }
  return pages;
}

function ukNamespaces(ctx) {
  try {
    const head = JSON.parse(ctx.read(UK_JSON) ?? "");
    const base = JSON.parse(ctx.readBase?.(UK_JSON) ?? "");
    if (!head || !base || typeof head !== "object" || typeof base !== "object") return null;
    return [...new Set([...Object.keys(head), ...Object.keys(base)])].filter((k) => JSON.stringify(head[k]) !== JSON.stringify(base[k]));
  } catch {
    return null;
  }
}

/**
 * @param {{ files: Array<string | { path: string, status?: string }>, ctx: object }} i
 * @returns {{ plan: object, outputs: object }}
 */
export function analyze({ files, ctx, onUnparsed }) {
  const entries = files.map((f) => (typeof f === "string" ? { path: f, status: "M" } : { path: f.path, status: f.status ?? "M" }));
  const plan = emptyPlan();
  const global = () => Object.assign(plan, fullPlan(), { urls: plan.urls });
  const e2eAll = () => ((plan.e2e = true), (plan.e2eAll = true));
  const e2ePages = () => (plan.e2e = true);
  const lhAll = () => (plan.urlsAll = true);

  const lhciUrls = (() => {
    try {
      return JSON.parse(ctx.read("lighthouserc.json")).ci.collect.url.map((u) => new URL(u).pathname);
    } catch {
      return null;
    }
  })();
  const pkg = (() => {
    try {
      return JSON.parse(ctx.read("package.json") ?? "{}") ?? {};
    } catch {
      return {};
    }
  })();
  const siteSpecs = new Set([...`${pkg.scripts?.["test:static"] ?? ""} ${pkg.scripts?.["test:contract"] ?? ""}`.matchAll(/\btests\/([\w.-]+\.test\.mjs)/g)].map((m) => m[1]));

  let graph = null;
  const seeds = new Set();
  const srcFiles = [];
  for (const { path: p, status } of entries) {
    if (typeof p !== "string" || p === "" || p.startsWith("/") || /[\\\0\n\r]/.test(p) || p.split("/").some((s) => s === "" || s === "." || s === "..")) {
      global();
      continue;
    }
    if (isAllowListed(p)) continue; // docs, README, LICENSE ...: cannot change a heavy result (docs/claims.md is carved out)
    const spec = /^tests\/([\w.-]+\.test\.mjs)$/.exec(p)?.[1];
    if (SMOKE_FILES.has(p)) { e2eAll(); continue; }
    if (SITE_ONLY_EXACT.has(p) || /^\.gitleaks/.test(p) || p.startsWith("ops/") || /^scripts\/forbid_[\w.-]+\.sh$/.test(p) || (spec && siteSpecs.has(spec))) continue;
    if (p.startsWith("public/icons/")) { e2eAll(); plan.booking = true; continue; }
    if (GLOBAL_EXACT.has(p) || p.startsWith(".github/actions/") || /^src\/[^/]+\.d\.ts$/.test(p) || p.startsWith("public/")) { global(); continue; }
    if (p === "scripts/check-responsive.mjs") continue; // the `responsive` job runs on every PR
    if (p.startsWith("tests/helpers/") || p.startsWith("tests/fixtures/") || p === "scripts/run-tests.mjs") { e2eAll(); plan.booking = true; continue; }
    if (p === "scripts/lighthouse-ssr.mjs" || p === "scripts/check-axe.mjs") { plan.booking = true; continue; }
    if (p === "scripts/measure-cls.mjs") { e2ePages(); continue; }
    if (p === "lighthouserc.json" || p === "scripts/ci/lhci-medians.mjs" || p === "scripts/ci/lhci-subset.mjs") { lhAll(); continue; }
    if (["scripts/check-admin.mjs", "scripts/render-admin.mjs", "scripts/lighthouserc-admin.json", "scripts/lib/admin-harness.mjs", "scripts/lib/catalog-mock.mjs"].includes(p)) { e2ePages(); plan.admin = true; continue; }
    if (p === "scripts/lib/gzSize.mjs" || p === "docs/claims.md") { e2eAll(); continue; }
    if (spec) {
      if (BOOKING_SPECS.has(spec)) plan.booking = true;
      else e2eAll();
      continue;
    }
    if (p.startsWith("src/")) {
      if (status === "D" || status === "R") { global(); continue; }
      srcFiles.push(p);
      continue;
    }
    global(); // deny by default: no rule knows this path
  }

  if (srcFiles.length) {
    if (!lhciUrls) global();
    else {
      graph = buildGraph(ctx);
      for (const [path, reason] of graph.unparsed) onUnparsed?.(path, reason);
      if (graph.unparsed.size > 0) global(); // a file the walker cannot read leaves the graph incomplete: fail closed
      const textsWith = (re) => [...graph.texts].filter(([, t]) => re.test(t)).map(([f]) => f);
      for (const p of srcFiles) {
        if (p === UK_JSON) {
          const changed = ukNamespaces(ctx);
          if (changed === null) { global(); continue; }
          for (const ns of changed) {
            const refs = textsWith(new RegExp("[\"'`]" + ns.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\."));
            const refs2 = refs.filter((f) => f !== UK_JSON);
            if (refs2.length === 0) global();
            for (const f of refs2) seeds.add(f);
          }
          continue;
        }
        const coll = /^src\/content\/([^/]+)\//.exec(p)?.[1];
        if (coll) {
          const callers = textsWith(new RegExp("\\bget(?:Collection|Entry)\\(\\s*[\"']" + coll + "[\"']"));
          if (callers.length === 0) global();
          for (const f of callers) seeds.add(f);
          continue;
        }
        if (!graph.files.has(p)) { global(); continue; } // changed but absent from the head tree: odd, run everything
        seeds.add(p);
      }
      for (const seed of seeds) {
        const pages = reachedPages(graph, seed);
        if (pages.length === 0 || pages.includes(MIDDLEWARE)) { global(); continue; } // imported by the middleware = runs on every route
        plan.e2e = true;
        for (const page of pages) {
          const info = pageInfo(page, lhciUrls);
          if (info.booking) (plan.booking = true, (plan.e2eAll = true));
          if (info.admin) plan.admin = true;
          for (const u of info.urls) plan.urls.add(u);
        }
      }
    }
  }
  return { plan, outputs: toOutputs(plan, lhciUrls ?? []) };
}

/** Spec file name -> is it in the booking area (skipped from the pool when `e2e_exclude` applies). */
export const inBookingArea = (file) => new RegExp(E2E_EXCLUDE).test(basename(file));
