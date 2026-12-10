// Phase 055 TC-1 (meta): the classifier that decides whether the heavy CI jobs run (scripts/ci/classify-changes.mjs).
// Deny by default: only an all-allow-list diff (or a draft, which the gate then fails) skips them; every doubt, error and promotion PR runs them.
// Pure Node: needs no server and no build.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { ALLOW_EXACT, ALLOW_PREFIXES, classify, isAllowListed } from "../scripts/ci/classify-changes.mjs";
import { E2E_EXCLUDE, buildGraph, fsContext, parseRefs, reachedPages } from "../scripts/ci/impact.mjs";

// The real head tree (this checkout) is the context of the impact analysis; the base copy of uk.json is the head copy unless a test says otherwise.
const real = fsContext(ROOT, { readBase: (p) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } } });
const ctx = (over = {}) => ({ ...real, ...over });
const dev = (files, extra = {}) => classify({ baseRef: "dev", files, ctx: real, ...extra });
/** The two fields the old rows were written against. */
const hr = ({ heavy, reason }) => ({ heavy, reason });
const LHCI = JSON.parse(readFileSync(join(ROOT, "lighthouserc.json"), "utf8")).ci.collect.url.map((u) => new URL(u).pathname);

describe("TC-1 classifier table", () => {
  test("root README.md only -> heavy=false (allowlist)", () => assert.deepEqual(hr(dev(["README.md"])), { heavy: false, reason: "allowlist" }));
  test("docs / LICENSE / .gitignore / issue templates / .claude only -> heavy=false", () =>
    assert.equal(dev(["docs/x.md", "LICENSE", ".gitignore", ".github/ISSUE_TEMPLATE/bug.md", ".claude/commands/x.md", "CHANGELOG.md"]).heavy, false));
  test("docs/claims.md is read by tests/booking-lib.test.mjs (heavy e2e): alone, or among allow-listed files -> heavy=true", () => {
    assert.equal(isAllowListed("docs/claims.md"), false);
    assert.deepEqual(hr(dev(["docs/claims.md"])), { heavy: true, reason: "selective" }); // e2e only: no page or Lighthouse URL reads it
    assert.equal(dev(["README.md", "docs/other.md", "docs/claims.md"]).heavy, true);
    assert.equal(isAllowListed("docs/claims.md.bak"), true, "only the exact file is carved out");
  });
  test("src/content/legal/uk/privacy.md -> heavy=true (content renders pages)", () => assert.equal(dev(["src/content/legal/uk/privacy.md"]).heavy, true));
  test("public/_headers -> true", () => assert.equal(dev(["public/_headers"]).heavy, true));
  test(".github/workflows/ci.yml -> true", () => assert.equal(dev([".github/workflows/ci.yml"]).heavy, true));
  test("one site file among allow-listed ones -> true", () => assert.equal(dev(["README.md", "docs/claims.md", "src/pages/index.astro"]).heavy, true));
  test("empty diff -> true (fail-safe)", () => assert.deepEqual(hr(dev([])), { heavy: true, reason: "empty-diff" }));
  test("missing/invalid file list -> true", () => {
    assert.equal(dev(undefined).heavy, true);
    assert.equal(dev("README.md").heavy, true);
  });
  test("draft -> false (deferred; the gate fails it)", () => assert.deepEqual(hr(dev(["src/pages/index.astro"], { draft: true })), { heavy: false, reason: "draft" }));
  test("draft + label full-ci -> true", () => assert.equal(dev(["src/pages/index.astro"], { draft: true, labels: ["full-ci"] }).heavy, true));
  test("label full-ci on a docs-only ready PR -> true", () => assert.equal(dev(["README.md"], { labels: ["x", "full-ci"] }).heavy, true));
  test("full-ci label on a draft docs-only PR -> heavy=true (reason full-ci); a draft without the label stays deferred", () => {
    assert.deepEqual(hr(dev(["README.md"], { draft: true, labels: ["full-ci"] })), { heavy: true, reason: "full-ci" });
    assert.deepEqual(hr(dev(["README.md"], { draft: true, labels: ["bug"] })), { heavy: false, reason: "draft" });
  });
  test("base main -> true even for a draft, an allow-list-only diff and an empty diff (promotion PR)", () => {
    assert.equal(classify({ baseRef: "main", files: ["README.md"], draft: true }).heavy, true);
    assert.equal(classify({ baseRef: "main", files: [], draft: true }).heavy, true);
    assert.equal(classify({ baseRef: "main", files: ["docs/x.md"], draft: false, labels: [] }).reason, "promotion");
  });
  test("a classifier error, an unknown or missing base -> true", () => {
    assert.equal(dev(["README.md"], { error: new Error("boom") }).heavy, true);
    assert.equal(dev(["README.md"], { error: "x", draft: true }).heavy, true);
    assert.equal(classify({ files: ["README.md"] }).heavy, true);
    assert.equal(classify({ baseRef: "staging", files: ["README.md"] }).heavy, true);
    assert.equal(classify().heavy, true);
  });
  test("draft is only the boolean true (a string or undefined is not a draft: more work, never less)", () => {
    assert.equal(dev(["src/a.astro"], { draft: "true" }).heavy, true);
    assert.equal(dev(["src/a.astro"], { draft: undefined }).heavy, true);
  });
});

describe("TC-1 allow-list (Q6) is pinned", () => {
  test("the allow-list is exactly the owner's list: falsified by moving src/content (or anything else) into it", () => {
    assert.deepEqual([...ALLOW_EXACT], ["LICENSE", ".gitignore"]);
    assert.deepEqual([...ALLOW_PREFIXES], ["docs/", ".github/ISSUE_TEMPLATE/", ".claude/"]);
    for (const p of ["src/content/legal/uk/privacy.md", "src/i18n/uk.json", "public/_headers", "scripts/ci/gate.mjs", "tests/a.test.mjs", "package.json", "package-lock.json", "astro.config.mjs", ".nvmrc", "lighthouserc.json", "lychee.toml", "wrangler.jsonc", ".github/workflows/ci.yml", ".github/CODEOWNERS", ".gitleaks.toml", ".htmlvalidate.json", "ops/x.md"])
      assert.equal(isAllowListed(p), false, p);
  });
  test("odd spellings never count as allow-listed", () => {
    for (const p of ["docs/../src/pages/index.astro", "docs//x.md", "./README.md", "/README.md", "docs", ".claude", ".github/ISSUE_TEMPLATE", "LICENSE.txt", "a/README.md", "src/README.md", ".md", "docs\\x.md", "README.md\n", "", undefined, null, 5])
      assert.equal(isAllowListed(p), false, String(p));
    for (const p of ["README.md", "docs/a/b.md", ".claude/x/y.json", ".github/ISSUE_TEMPLATE/config.yml"]) assert.equal(isAllowListed(p), true, p);
  });
});

describe("TC-1 the CLI (what the `changes` job runs), against a throwaway git repo", () => {
  const script = join(ROOT, "scripts/ci/classify-changes.mjs");
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=ci@test", "-c", "user.name=ci", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();
  const repo = mkdtempSync(join(tmpdir(), "beautica-ci-classify-"));
  const outDir = mkdtempSync(join(tmpdir(), "beautica-ci-classify-out-")); // GITHUB_OUTPUT files live outside the repo: they must not enter the diff
  const put = (rel, text) => (mkdirSync(dirname(join(repo, rel)), { recursive: true }), writeFileSync(join(repo, rel), text));
  git(repo, "init", "-q");
  put("src/x.astro", "x");
  put("README.md", "a");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const run = (head, env = {}) => {
    const out = join(outDir, `out-${Math.random().toString(36).slice(2)}`);
    writeFileSync(out, "");
    execFileSync(process.execPath, [script], { cwd: repo, env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, BASE_REF: "dev", BASE_SHA: base, HEAD_SHA: head, DRAFT: "false", LABELS_JSON: "[]", ...env }, stdio: "pipe" });
    return Object.fromEntries(readFileSync(out, "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  };
  const pick = ({ heavy, reason }) => ({ heavy, reason });
  /** Outputs that narrow a full run (must be empty for every row that runs everything). */
  const everything = (o) => Object.entries({ run_e2e: "true", run_e2e_booking: "true", run_lighthouse: "true", e2e_scope: "all", lh_urls: "all", lh_admin: "true", e2e_exclude: "" }).filter(([k, v]) => o[k] !== v);
  const commit = (msg) => (git(repo, "add", "-A"), git(repo, "commit", "-qm", msg), git(repo, "rev-parse", "HEAD"));

  test("README.md change -> heavy=false reason=allowlist (every run_* false); the same diff with base main -> true, everything", () => {
    put("README.md", "b");
    const head = commit("docs");
    assert.deepEqual(pick(run(head)), { heavy: "false", reason: "allowlist" });
    assert.deepEqual(pick(run(head, { BASE_REF: "main" })), { heavy: "true", reason: "promotion" });
    assert.deepEqual(pick(run(head, { DRAFT: "true" })), { heavy: "false", reason: "draft" });
    assert.equal(run(head, { DRAFT: "true", LABELS_JSON: '["full-ci"]' }).heavy, "true");
    assert.equal(run(head).run_e2e + run(head).run_e2e_booking + run(head).run_lighthouse, "falsefalsefalse");
    assert.deepEqual(everything(run(head, { BASE_REF: "main" })), []);
  });
  test("moving src/x.astro into docs/ is a site-file change (a rename lists both paths)", () => {
    mkdirSync(join(repo, "docs"));
    git(repo, "mv", "src/x.astro", "docs/x.astro");
    const head = commit("rename");
    assert.deepEqual(pick(run(head)), { heavy: "true", reason: "site-files" }); // the deleted src file is a doubt: everything
  });
  test("a bad sha, an unknown base object or garbage labels -> heavy=true classifier-error", () => {
    for (const o of [run("nothex"), run("0".repeat(40)), run(git(repo, "rev-parse", "HEAD"), { LABELS_JSON: "{not json" }), run(git(repo, "rev-parse", "HEAD"), { BASE_SHA: "" })]) {
      assert.deepEqual(pick(o), { heavy: "true", reason: "classifier-error" });
      assert.deepEqual(everything(o), []);
    }
  });
  test("an empty diff (head == base) -> heavy=true", () => assert.deepEqual(pick(run(base)), { heavy: "true", reason: "empty-diff" }));
  test("cleanup", () => (rmSync(repo, { recursive: true, force: true }), rmSync(outDir, { recursive: true, force: true })));
});

// ---------------------------------------------------------------- CI pass 2: impact selection (scripts/ci/impact.mjs). Real tree, no build, no server.
const imp = (files, over) => {
  const r = classify({ baseRef: "dev", files, ctx: over ? ctx(over) : real });
  return r;
};
const EVERYTHING = { run_e2e: true, run_e2e_booking: true, run_lighthouse: true, e2e_scope: "all", lh_urls: "all", lh_admin: true, e2e_exclude: "" };
const pickOut = (r) => ({ run_e2e: r.run_e2e, run_e2e_booking: r.run_e2e_booking, run_lighthouse: r.run_lighthouse, e2e_scope: r.e2e_scope, lh_urls: r.lh_urls, lh_admin: r.lh_admin, e2e_exclude: r.e2e_exclude });
const ukText = readFileSync(join(ROOT, "src/i18n/uk.json"), "utf8");
const ukWith = (mut) => { const j = JSON.parse(ukText); mut(j); return JSON.stringify(j, null, 2); };

describe("impact selection: site-only files run no heavy job", () => {
  test("gate.mjs only -> every run_* false, heavy false, reason selective (the `site` + `responsive` jobs still run)", () => {
    const r = imp(["scripts/ci/gate.mjs"]);
    assert.equal(r.heavy, false);
    assert.equal(r.reason, "selective");
    assert.deepEqual([r.run_e2e, r.run_e2e_booking, r.run_lighthouse, r.lh_urls, r.lh_admin], [false, false, false, "none", false]);
  });
  test("the site-only list: classifier scripts, smoke, dependabot, the 3 other workflows, gitleaks, lychee, html-validate, ops/**, check scripts, forbid_*.sh, a spec named in test:static / test:contract", () => {
    for (const f of ["scripts/ci/classify-changes.mjs", "scripts/ci/impact.mjs", "scripts/ci/smoke.sh", ".github/dependabot.yml", ".github/workflows/gitleaks.yml", ".github/workflows/promotion-source.yml", ".github/workflows/post-deploy-smoke.yml", ".gitleaks.toml", ".gitleaksignore", "lychee.toml", ".htmlvalidate.json", "ops/x/y.md", "scripts/check-tokens.mjs", "scripts/check-claims.mjs", "scripts/check-no-todo-owner.mjs", "scripts/list-not-live.mjs", "scripts/generate-assets.mjs", "scripts/forbid_pull_request_target_outside_promotion.sh", "tests/static-build.test.mjs", "tests/ci-wiring.test.mjs", "tests/privacy-telegram.test.mjs", "tests/node-parity.test.mjs"])
      assert.deepEqual([f, imp([f]).heavy], [f, false]);
  });
  test("check-responsive.mjs runs the `responsive` job only (no heavy job)", () => assert.equal(imp(["scripts/check-responsive.mjs"]).heavy, false));
  test("falsified: a spec that is NOT in test:static / test:contract is not site-only", () => assert.equal(imp(["tests/pages.test.mjs"]).heavy, true));
});

describe("impact selection: src files follow the import graph", () => {
  test("src/pages/privacy.astro -> e2e pages scope, Lighthouse /privacy.html only, no booking, no admin", () => {
    const r = imp(["src/pages/privacy.astro"]);
    assert.deepEqual(pickOut(r), { run_e2e: true, run_e2e_booking: false, run_lighthouse: true, e2e_scope: "pages", lh_urls: "/privacy.html", lh_admin: false, e2e_exclude: E2E_EXCLUDE });
    assert.equal(r.reason, "selective");
  });
  test("a booking component (BookingFlow) -> e2e all + booking, no static Lighthouse URL", () => {
    assert.deepEqual(pickOut(imp(["src/components/book/BookingFlow.astro"])), { run_e2e: true, run_e2e_booking: true, run_lighthouse: false, e2e_scope: "all", lh_urls: "none", lh_admin: false, e2e_exclude: "" });
  });
  test("CancelPage -> booking (the Worker route serves its shell) + /l/cancel.html and /l/cancel-confirmed.html", () => {
    const r = imp(["src/components/book/CancelPage.astro"]);
    assert.equal(r.run_e2e_booking, true);
    assert.equal(r.e2e_scope, "all");
    assert.equal(r.lh_urls, "/l/cancel-confirmed.html /l/cancel.html");
  });
  test("styles/tokens.css, Layout.astro -> everything (every page imports them)", () => {
    for (const f of ["src/styles/tokens.css", "src/components/Layout.astro"]) assert.deepEqual(pickOut(imp([f])), EVERYTHING, f);
  });
  test("an admin page -> Lighthouse admin gate only (no static URL, no booking), e2e pages", () => {
    const r = imp(["src/pages/admin/requests.astro"]);
    assert.deepEqual([r.run_e2e, r.run_e2e_booking, r.run_lighthouse, r.lh_urls, r.lh_admin, r.e2e_scope], [true, false, true, "none", true, "pages"]);
  });
  test("an unknown path, an orphan src file and a deleted src file -> everything (deny by default)", () => {
    for (const files of [["weird/new-file.txt"], ["src/lib/does-not-exist-anywhere.ts"], [{ path: "src/lib/nav.ts", status: "D" }], ["../etc/passwd"], [".github/CODEOWNERS"]])
      assert.deepEqual(pickOut(imp(files)), EVERYTHING, JSON.stringify(files));
  });
  test("a src file that exists but no page imports -> everything", () => {
    const orphan = ctx({ list: (d) => [...real.list(d), "src/lib/orphan-zzz.ts"], read: (p) => (p === "src/lib/orphan-zzz.ts" ? "export const x = 1;\n" : real.read(p)) });
    assert.deepEqual(pickOut(imp(["src/lib/orphan-zzz.ts"], { list: orphan.list, read: orphan.read })), EVERYTHING);
  });
  test("a content-collection entry = a change to every file that reads the collection (legal -> the 4 legal pages; guides -> /porady + the guides)", () => {
    const l = imp(["src/content/legal/uk/privacy.md"]);
    assert.equal(l.lh_urls, "/delete-account.html /privacy.html /support.html /terms.html");
    assert.equal(l.run_e2e_booking, false);
    const g = imp(["src/content/guides/uk/yak-obraty-maistra-manikiuru.md"]);
    assert.ok(g.lh_urls.split(" ").includes("/porady.html") && g.lh_urls.split(" ").includes("/porady/yak-obraty-maistra-manikiuru.html"), g.lh_urls);
    assert.equal(imp(["src/content.config.ts"]).lh_urls, "all");
  });
  test("a collection nobody reads -> everything", () => {
    const c = ctx({ list: (d) => [...real.list(d), "src/content/ghost/a.md"] });
    assert.deepEqual(pickOut(imp(["src/content/ghost/a.md"], { list: c.list })), EVERYTHING);
  });
  test("a new page file is its own entry (e2e pages, no URL it is not listed under)", () => {
    const c = ctx({ list: (d) => [...real.list(d), "src/pages/zzz-new.astro"], read: (p) => (p === "src/pages/zzz-new.astro" ? "---\n---\n<p>x</p>\n" : real.read(p)) });
    const r = imp(["src/pages/zzz-new.astro"], { list: c.list, read: c.read });
    assert.deepEqual([r.run_e2e, r.run_e2e_booking, r.lh_urls, r.e2e_scope], [true, false, "none", "pages"]);
  });
});

describe("impact selection: src/i18n/uk.json is diffed by top-level namespace", () => {
  const withUk = (head, base = ukText) => ({ read: (p) => (p === "src/i18n/uk.json" ? head : real.read(p)), readBase: (p) => (p === "src/i18n/uk.json" ? base : real.readBase(p)) });
  test("clients.* -> only /dlia-kliientiv.html, no booking", () => {
    const r = imp(["src/i18n/uk.json"], withUk(ukWith((j) => (j.clients.__x = "y"))));
    assert.equal(r.lh_urls, "/dlia-kliientiv.html");
    assert.equal(r.run_e2e_booking, false);
    assert.equal(r.e2e_scope, "pages");
  });
  test("site.* (read by Seo, on every page) -> everything", () => assert.deepEqual(pickOut(imp(["src/i18n/uk.json"], withUk(ukWith((j) => (j.site.__x = "y"))))), EVERYTHING));
  test("nav.* (the site header + footer tabs; the booking pages have their own top bar) -> every static page with that header, no booking", () => {
    const r = imp(["src/i18n/uk.json"], withUk(ukWith((j) => (j.nav.__x = "y"))));
    assert.equal(r.run_e2e_booking, false);
    assert.ok(r.lh_urls.split(" ").includes("/index.html") && r.lh_urls.split(" ").includes("/dlia-kliientiv.html"), r.lh_urls);
    assert.equal(r.e2e_scope, "pages");
  });
  test("a namespace no src file references, a malformed head, a malformed or missing base -> everything", () => {
    for (const o of [withUk(ukWith((j) => (j.zzzUnreferenced = { a: 1 }))), withUk("{not json"), withUk(ukText, "{broken"), { read: real.read, readBase: () => null }]) assert.deepEqual(pickOut(imp(["src/i18n/uk.json"], o)), EVERYTHING);
  });
  test("a whitespace-only change (same JSON) affects nothing", () => assert.equal(imp(["src/i18n/uk.json"], withUk(JSON.stringify(JSON.parse(ukText)))).heavy, false));
});

describe("impact selection: non-src rules", () => {
  const out = (f) => pickOut(imp([f]));
  test("global files -> everything", () => {
    for (const f of ["package.json", "package-lock.json", ".nvmrc", "astro.config.mjs", "wrangler.jsonc", "tsconfig.json", ".github/workflows/ci.yml", ".github/actions/x/action.yml", "src/middleware.ts", "src/env.d.ts", "src/content.config.ts", "public/_headers", "public/robots.txt", "scripts/subset-fonts.mjs"]) assert.deepEqual(out(f), EVERYTHING, f);
  });
  test("tests/review-page.test.mjs (and the other booking specs) -> booking only", () => {
    for (const f of ["tests/review-page.test.mjs", "tests/book-salon-wizard.test.mjs", "tests/book-axe.test.mjs"]) assert.deepEqual([out(f).run_e2e, out(f).run_e2e_booking, out(f).run_lighthouse], [false, true, false], f);
  });
  test("any other tests/*.test.mjs, tests/helpers, tests/fixtures, run-tests.mjs -> e2e all (helpers, fixtures and the runner also booking)", () => {
    assert.deepEqual([out("tests/pages.test.mjs").run_e2e, out("tests/pages.test.mjs").e2e_scope, out("tests/pages.test.mjs").run_e2e_booking], [true, "all", false]);
    for (const f of ["tests/helpers/browser.mjs", "tests/fixtures/x.json", "scripts/run-tests.mjs"]) assert.deepEqual([out(f).run_e2e, out(f).run_e2e_booking, out(f).run_lighthouse], [true, true, false], f);
  });
  test("lighthouse scripts: lighthouserc.json / lhci-medians / lhci-subset -> Lighthouse all URLs only; lighthouse-ssr + check-axe -> booking; measure-cls -> e2e pages", () => {
    for (const f of ["lighthouserc.json", "scripts/ci/lhci-medians.mjs", "scripts/ci/lhci-subset.mjs"]) assert.deepEqual([out(f).run_e2e, out(f).run_lighthouse, out(f).lh_urls, out(f).lh_admin], [false, true, "all", false], f);
    for (const f of ["scripts/lighthouse-ssr.mjs", "scripts/check-axe.mjs"]) assert.deepEqual([out(f).run_e2e, out(f).run_e2e_booking, out(f).run_lighthouse], [false, true, false], f);
    assert.deepEqual([out("scripts/measure-cls.mjs").run_e2e, out("scripts/measure-cls.mjs").e2e_scope, out("scripts/measure-cls.mjs").run_e2e_booking], [true, "pages", false]);
  });
  test("admin gate files -> e2e pages + the admin Lighthouse legs", () => {
    for (const f of ["scripts/check-admin.mjs", "scripts/render-admin.mjs", "scripts/lighthouserc-admin.json", "scripts/lib/admin-harness.mjs", "scripts/lib/catalog-mock.mjs"]) assert.deepEqual([out(f).run_e2e, out(f).e2e_scope, out(f).lh_admin, out(f).lh_urls, out(f).run_e2e_booking], [true, "pages", true, "none", false], f);
  });
  test("gzSize / docs/claims.md -> e2e all; public/icons/** -> e2e all + booking", () => {
    for (const f of ["scripts/lib/gzSize.mjs", "docs/claims.md"]) assert.deepEqual([out(f).run_e2e, out(f).e2e_scope, out(f).run_e2e_booking, out(f).run_lighthouse], [true, "all", false, false], f);
    assert.deepEqual([out("public/icons/star.svg").run_e2e, out("public/icons/star.svg").run_e2e_booking, out("public/icons/star.svg").e2e_scope], [true, true, "all"]);
  });
  test("every path of the table exists in the tree (a rename must update the table, not silently fall to everything)", () => {
    for (const f of ["scripts/ci/classify-changes.mjs", "scripts/ci/impact.mjs", "scripts/ci/gate.mjs", "scripts/ci/smoke.sh", "scripts/ci/lhci-medians.mjs", "scripts/ci/lhci-subset.mjs", "scripts/check-responsive.mjs", "scripts/check-admin.mjs", "scripts/render-admin.mjs", "scripts/lighthouserc-admin.json", "scripts/lib/admin-harness.mjs", "scripts/lib/catalog-mock.mjs", "scripts/lib/gzSize.mjs", "scripts/lighthouse-ssr.mjs", "scripts/check-axe.mjs", "scripts/measure-cls.mjs", "scripts/run-tests.mjs", "scripts/subset-fonts.mjs", "src/content.config.ts", "src/middleware.ts", "lighthouserc.json", "docs/claims.md", "public/icons/star.svg", ".github/dependabot.yml"]) assert.notEqual(real.read(f), null, f);
  });
});

describe("impact selection: promotion, full-ci, doubts keep running everything", () => {
  test("base main and full-ci with a docs-only diff -> everything, reason promotion / full-ci", () => {
    const a = classify({ baseRef: "main", files: ["docs/a.md"], ctx: real });
    const b = dev(["docs/a.md"], { labels: ["full-ci"] });
    assert.deepEqual([a.reason, b.reason], ["promotion", "full-ci"]);
    for (const r of [a, b]) assert.deepEqual(pickOut(r), EVERYTHING);
  });
  test("classifier error, unknown base, empty diff -> everything with the full outputs", () => {
    for (const r of [classify({ baseRef: "dev", files: ["a"], error: new Error("x") }), classify({ baseRef: "x", files: ["a"] }), dev([])]) assert.deepEqual(pickOut(r), EVERYTHING);
  });
  test("a draft or an allow-listed diff runs nothing (the gate decides)", () => {
    for (const r of [dev(["src/pages/index.astro"], { draft: true }), dev(["docs/a.md"])]) assert.deepEqual([r.run_e2e, r.run_e2e_booking, r.run_lighthouse, r.lh_admin], [false, false, false, false]);
  });
});

describe("the src import walker (parseRefs / buildGraph)", () => {
  test("every import form is read: import from, bare import, export from, import(), <script src>, CSS @import + url(), relative src; ?raw / ?url stripped; bare packages ignored", () => {
    const refs = [...parseRefs("src/x.astro", `---\nimport A from "./a.astro";\nimport { b,\n c } from '../b';\nimport type { T } from "./t";\nimport "./side";\nexport { z } from "./z";\nconst m = await import("./dyn");\nimport raw from "./r.txt?raw";\nimport npm from "@scope/pkg";\nimport u from "./u.woff2?url";\n---\n<script src="../scripts/s.ts"></script><img src="./i.png"><a href="https://x.y">`)];
    for (const want of ["./a.astro", "../b", "./t", "./side", "./z", "./dyn", "./r.txt", "./u.woff2", "../scripts/s.ts", "./i.png"]) assert.ok(refs.includes(want), `${want} missing from ${refs}`);
    assert.ok(!refs.some((r) => r.includes("scope")), "a bare package is not a src edge");
    const css = [...parseRefs("src/a.css", `@import "./b.css";\n@import url("./c.css");\n@font-face { src: url(../fonts/f.woff2) format("woff2"); } .x { background: url(data:image/png;base64,AAA) }`)];
    assert.deepEqual(css.sort(), ["../fonts/f.woff2", "./b.css", "./c.css"]);
  });
  test("Layout.astro is reached by every one of the 16 Lighthouse URLs; l/cancel.astro reaches lib/booking/duration.ts", () => {
    const g = buildGraph(real);
    const urls = new Set(reachedPages(g, "src/components/Layout.astro").flatMap((p) => LHCI.filter((u) => new RegExp("^" + p.slice("src/pages".length).replace(/\.(astro|ts)$/, "").replace(/\[[.\w]+\]/g, "[^/]+") + "$").test(u.replace(/\.html$/, "")))));
    assert.equal(urls.size, LHCI.length, `Layout reaches ${urls.size} of ${LHCI.length}`);
    assert.equal(LHCI.length, 16);
    assert.ok(reachedPages(g, "src/lib/booking/duration.ts").includes("src/pages/l/cancel.astro"));
  });
  test("src/pages/porady/[slug].astro stands for the listed guide URLs and not for /porady", () => {
    const r = imp(["src/pages/porady/[slug].astro"]);
    const urls = r.lh_urls.split(" ");
    assert.ok(urls.length >= 2 && urls.every((u) => u.startsWith("/porady/")), r.lh_urls);
  });
});

describe("e2e_exclude: the booking-area spec files skipped when no booking page is affected", () => {
  const re = new RegExp(E2E_EXCLUDE);
  const specs = readdirSync(join(ROOT, "tests")).filter((f) => f.endsWith(".test.mjs"));
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const siteSpecs = `${pkg.scripts["test:static"]} ${pkg.scripts["test:contract"]}`;
  const uncommented = (f) => readFileSync(join(ROOT, "tests", f), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  const BOOKING = /["'`]\/(book|book-steps|c|r)\/|\/api\/ics|helpers\/(book|salon)\.mjs/;
  const STATIC = /["'`]\/(privacy|terms|support|delete-account|dlia-|porady|l\/|404|api\/delete|admin)|["'`]\/["'`]/;
  const pool = specs.filter((f) => !siteSpecs.includes(`tests/${f}`));
  test("found the pool (a broken read would pass vacuously)", () => assert.ok(pool.length > 55));
  test("every spec that only exercises booking routes matches the area regex (else it would run, wastefully, but never the reverse)", () => {
    const bookingOnly = pool.filter((f) => BOOKING.test(uncommented(f)) && !STATIC.test(uncommented(f)));
    assert.ok(bookingOnly.length > 15);
    assert.deepEqual(bookingOnly.filter((f) => !re.test(f) && f !== "book-webotp-guards.test.mjs"), []);
  });
  test("no spec that only exercises static / admin routes matches it (it would be skipped when it should run)", () => {
    const staticOnly = pool.filter((f) => STATIC.test(uncommented(f)) && !BOOKING.test(uncommented(f)));
    assert.ok(staticOnly.length > 8);
    assert.deepEqual(staticOnly.filter((f) => re.test(f)), []);
  });
  test("the keep-list: book-webotp-guards stays in the pool; mixed specs (headers-seo, pages, token-route-trailing-slash, analytics, mobile-nav) are not skipped", () => {
    for (const f of ["book-webotp-guards.test.mjs", "headers-seo.test.mjs", "pages.test.mjs", "token-route-trailing-slash.test.mjs", "analytics.test.mjs", "mobile-nav.test.mjs", "middleware-log.test.mjs"]) assert.equal(re.test(f), false, f);
    for (const f of ["book-axe.test.mjs", "booking-pages.test.mjs", "review-page.test.mjs", "guest-cancel-flow.test.mjs", "otp-format.test.mjs", "service-hint.test.mjs", "ssr-html-valid.test.mjs", "api-ics-contract.test.mjs", "book-reminders.test.mjs", "reminder-channel.test.mjs"]) assert.equal(re.test(f), true, f);
  });
});

describe("audit cycle 1: dist_relevant (gates `responsive`) and lint_relevant (gates `lint`)", () => {
  const flags = (r) => [r.dist_relevant, r.lint_relevant];
  test("every file docs / *.md / LICENSE / CODEOWNERS / dependabot / issue template -> dist_relevant=false", () => {
    for (const f of ["README.md", "docs/x.md", "docs/claims.md", "notes/a/b.md", "LICENSE", ".github/CODEOWNERS", ".github/dependabot.yml", ".github/ISSUE_TEMPLATE/bug.yml"])
      assert.equal(dev([f]).dist_relevant, false, f);
    assert.equal(dev(["README.md", "docs/a.md", "LICENSE", ".github/CODEOWNERS"]).dist_relevant, false);
  });
  test("ONE other file flips it to true: ci.yml, check-responsive, astro config, package*.json, src/**, public/**, wrangler, a markdown file under src/ or public/", () => {
    for (const f of [".github/workflows/ci.yml", "scripts/check-responsive.mjs", "astro.config.mjs", "package.json", "package-lock.json", "src/pages/privacy.astro", "src/content/legal/uk/privacy.md", "public/_headers", "public/x.md", "wrangler.jsonc", "tests/x.md", "scripts/ci/gate.mjs"])
      assert.equal(dev([f]).dist_relevant, true, f);
    assert.equal(dev(["README.md", "scripts/check-responsive.mjs"]).dist_relevant, true);
  });
  test("odd spellings, an empty diff, a draft code diff, promotion, full-ci, a classifier error and an unknown base -> true", () => {
    assert.equal(dev(["docs/../src/pages/index.astro"]).dist_relevant, true);
    assert.equal(dev([]).dist_relevant, true);
    assert.equal(dev(["src/pages/index.astro"], { draft: true }).dist_relevant, true);
    assert.equal(classify({ baseRef: "main", files: ["README.md"] }).dist_relevant, true);
    assert.equal(dev(["README.md"], { labels: ["full-ci"] }).dist_relevant, true);
    assert.equal(dev(["README.md"], { error: new Error("boom") }).dist_relevant, true);
    assert.equal(classify({ baseRef: "staging", files: ["README.md"] }).dist_relevant, true);
    assert.equal(classify({ baseRef: "dev", files: ["src/pages/index.astro"], ctx: { read: () => { throw new Error("x"); }, list: () => [], readBase: () => null } }).dist_relevant, true);
  });
  test("docs-only draft or allowlist diff: dist_relevant=false (a skipped `responsive` is provable)", () => {
    assert.deepEqual(flags(dev(["README.md"])), [false, false]);
    assert.deepEqual(flags(dev(["docs/x.md"], { draft: true })), [false, false]);
  });
  test("lint_relevant=true for any .github/** or *.sh file, else false; every doubt -> true", () => {
    for (const f of [".github/workflows/ci.yml", ".github/CODEOWNERS", ".github/dependabot.yml", ".github/ISSUE_TEMPLATE/bug.yml", "scripts/ci/smoke.sh", "scripts/forbid_x.sh", "a/b/c.sh"]) assert.equal(dev([f]).lint_relevant, true, f);
    for (const f of ["README.md", "src/pages/privacy.astro", "scripts/ci/gate.mjs", "package.json", "docs/x.md", "scripts/x.shx"]) assert.equal(dev([f]).lint_relevant, false, f);
    assert.equal(dev(["README.md", "scripts/ci/smoke.sh"]).lint_relevant, true);
    assert.equal(dev([]).lint_relevant, true);
    assert.equal(classify({ baseRef: "main", files: ["README.md"] }).lint_relevant, true);
    assert.equal(dev(["README.md"], { error: "x" }).lint_relevant, true);
    assert.equal(dev(["README.md"], { labels: ["full-ci"] }).lint_relevant, true);
    assert.equal(classify({ files: ["README.md"] }).lint_relevant, true);
  });
  test("src/lib/mediaOrigin.ts (imported by src/middleware.ts, which runs on every route) -> everything, reason site-files", () => {
    const r = dev(["src/lib/mediaOrigin.ts"]);
    assert.deepEqual([r.reason, r.heavy], ["site-files", true]);
    assert.deepEqual(pickOut(r), EVERYTHING);
  });
});

describe("audit cycle 1: the CLI writes dist_relevant / lint_relevant (and `true` on a classifier error)", () => {
  const script = join(ROOT, "scripts/ci/classify-changes.mjs");
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=ci@test", "-c", "user.name=ci", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();
  const repo = mkdtempSync(join(tmpdir(), "beautica-ci-flags-"));
  const outDir = mkdtempSync(join(tmpdir(), "beautica-ci-flags-out-"));
  const put = (rel, text) => (mkdirSync(dirname(join(repo, rel)), { recursive: true }), writeFileSync(join(repo, rel), text));
  git(repo, "init", "-q");
  put("README.md", "a");
  put("scripts/x.sh", "#!/bin/sh\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  const base = git(repo, "rev-parse", "HEAD");
  const commit = (msg) => (git(repo, "add", "-A"), git(repo, "commit", "-qm", msg), git(repo, "rev-parse", "HEAD"));
  const run = (head, env = {}) => {
    const out = join(outDir, `o-${Math.random().toString(36).slice(2)}`);
    writeFileSync(out, "");
    execFileSync(process.execPath, [script], { cwd: repo, env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, BASE_REF: "dev", BASE_SHA: base, HEAD_SHA: head, DRAFT: "false", LABELS_JSON: "[]", ...env }, stdio: "pipe" });
    return Object.fromEntries(readFileSync(out, "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  };
  test("README only -> dist_relevant=false, lint_relevant=false; a .sh change -> lint_relevant=true, dist_relevant=true; a bad sha -> both true", () => {
    put("README.md", "b");
    const docs = commit("docs");
    const o = run(docs);
    assert.deepEqual([o.dist_relevant, o.lint_relevant], ["false", "false"]);
    put("scripts/x.sh", "#!/bin/sh\necho\n");
    const sh = commit("sh");
    const o2 = run(sh);
    assert.deepEqual([o2.dist_relevant, o2.lint_relevant], ["true", "true"]);
    const bad = run("nothex");
    assert.deepEqual([bad.reason, bad.dist_relevant, bad.lint_relevant], ["classifier-error", "true", "true"]);
  });
  test("cleanup", () => (rmSync(repo, { recursive: true, force: true }), rmSync(outDir, { recursive: true, force: true })));
});

describe("fail-closed made visible: the CLI warns about every file the impact graph cannot parse", () => {
  const script = join(ROOT, "scripts/ci/classify-changes.mjs");
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=ci@test", "-c", "user.name=ci", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8" }).trim();
  const repo = mkdtempSync(join(tmpdir(), "beautica-ci-warn-"));
  const outDir = mkdtempSync(join(tmpdir(), "beautica-ci-warn-out-"));
  const put = (rel, text) => (mkdirSync(dirname(join(repo, rel)), { recursive: true }), writeFileSync(join(repo, rel), text));
  const commit = (msg) => (git(repo, "add", "-A"), git(repo, "commit", "-qm", msg), git(repo, "rev-parse", "HEAD"));
  const run = (head, base) => {
    const summary = join(outDir, `s-${Math.random().toString(36).slice(2)}`);
    writeFileSync(summary, "");
    const stdout = execFileSync(process.execPath, [script], { cwd: repo, encoding: "utf8", env: { PATH: process.env.PATH, GITHUB_OUTPUT: join(outDir, "o"), GITHUB_STEP_SUMMARY: summary, BASE_REF: "dev", BASE_SHA: base, HEAD_SHA: head, DRAFT: "false", LABELS_JSON: "[]" } });
    return { stdout, summary: readFileSync(summary, "utf8") };
  };
  git(repo, "init", "-q");
  put("lighthouserc.json", JSON.stringify({ ci: { collect: { url: ["http://localhost/privacy.html"] } } }));
  put("package.json", "{}");
  put("src/pages/privacy.astro", `---\nimport { a } from "../lib/a";\n---\n<p />`);
  put("src/lib/a.ts", "export const a = 1;");
  const base = (git(repo, "add", "-A"), git(repo, "commit", "-qm", "base"), git(repo, "rev-parse", "HEAD"));
  test("a clean tree prints no warning and writes nothing to the step summary", () => {
    put("src/lib/a.ts", "export const a = 2;");
    const r = run(commit("a"), base);
    assert.ok(!/::warning/.test(r.stdout) && r.summary === "");
  });
  test("oversize + import(variable) + template import: one `::warning file=` line each, with the reason, on stdout AND in $GITHUB_STEP_SUMMARY; the run is everything", () => {
    put("src/lib/big.ts", "// pad\n".repeat(80000));
    put("src/lib/dynvar.ts", "const m = await import(name);");
    put("src/lib/tpl.ts", "const m = await import(`./x/${y}`);");
    const head = commit("odd");
    const r = run(head, base);
    const want = [["src/lib/big.ts", "oversize"], ["src/lib/dynvar.ts", "dynamic import(variable)"], ["src/lib/tpl.ts", "template-literal import"]]
      .map(([p, why]) => `::warning file=${p}::impact graph cannot parse ${p} (${why}); all src changes run the full suite`);
    for (const w of want) {
      assert.ok(r.stdout.split("\n").includes(w), `stdout lacks: ${w}`);
    }
    for (const [p, why] of [["src/lib/big.ts", "oversize"], ["src/lib/dynvar.ts", "dynamic import(variable)"], ["src/lib/tpl.ts", "template-literal import"]])
      assert.ok(r.summary.split("\n").includes(`- impact graph cannot parse \`${p}\` (${why}); all src changes run the full suite`), `summary lacks ${p}`);
    assert.match(r.stdout, /run_e2e=true/);
    assert.match(r.stdout, /lh_urls=all/);
  });
  test("a hostile file name (newline + `::error::` + `::stop-commands::`) cannot inject workflow commands: no injected `::` line, the warning is escaped, no raw newline from the path in the summary", () => {
    const evil = "src/lib/b\n::error::pwned,x::stop-commands::tok.ts";
    put(evil, "// pad\n".repeat(80000));
    const r = run(commit("evil"), base);
    const cmdLines = r.stdout.split("\n").filter((l) => l.startsWith("::"));
    assert.equal(cmdLines.filter((l) => /^::(error|stop-commands)/.test(l)).length, 0, "an injected command line");
    const mine = cmdLines.filter((l) => l.includes("pwned"));
    assert.equal(mine.length, 1, "exactly one line for the hostile path: the escaped warning");
    assert.ok(mine[0].startsWith("::warning file=src/lib/b%0A%3A%3Aerror%3A%3Apwned%2Cx%3A%3Astop-commands%3A%3Atok.ts::"), mine[0]);
    const line = r.summary.split("\n").find((l) => l.includes("pwned"));
    assert.ok(line?.startsWith("- impact graph cannot parse `src/lib/b\\n::error::pwned,x::stop-commands::tok.ts` (oversize)"), line);
    assert.ok(!r.summary.split("\n").some((l) => l.startsWith("::")), "a summary line starting with ::");
  });
  test("cleanup", () => (rmSync(repo, { recursive: true, force: true }), rmSync(outDir, { recursive: true, force: true })));
});
