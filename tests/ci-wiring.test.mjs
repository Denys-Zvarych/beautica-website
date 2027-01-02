// Phase 008/009 QA: the checks exist AND run on every PR. A spec nobody runs, a route Lighthouse never visits or a CI step with no
// time limit are regressions of the safety net itself. Reads .github/workflows/ci.yml, package.json, lighthouserc.json, scripts/.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gzipSync } from "node:zlib";
import { ROOT } from "./helpers/env.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const ci = read(".github/workflows/ci.yml");
const pkg = JSON.parse(read("package.json"));
const lhci = JSON.parse(read("lighthouserc.json"));
/** Steps of the workflow: { job, text } (a step starts with `      - ` inside a job). */
const steps = [];
for (const [, job, body] of ci.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|(?![\s\S]))/gm)) for (const s of body.split(/^      - /m).slice(1)) steps.push({ job, text: s });
const specs = readdirSync(join(ROOT, "tests")).filter((f) => f.endsWith(".test.mjs"));
const excluded = (/TEST_EXCLUDE:\s*([\w.,-]+)/.exec(ci)?.[1] ?? "").split(",").filter(Boolean);

// Phase 106 D10: the cause itself. Without keep_vars a deploy deletes the dashboard's bot check key and no guest can book.
describe("wrangler.jsonc keeps the prod booking settings", () => {
  const cfg = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
  test("keep_vars is on", () => assert.equal(cfg.keep_vars, true));
  test("the prod API address is exactly ours", () => assert.equal(cfg.vars.API_ORIGIN, "https://api.beautica.app"));
  test("no Turnstile test key in prod's vars", () => assert.deepEqual(Object.values(cfg.vars).filter((v) => /^[123]x0{10,}/.test(v)), []));
});

// Phase 108 D2 / D6. D2: a renamed binding (or limit) and the deletion mail fails or is unlimited. D6: a typo in the preview API address
// silently falls back to PROD (normalizeApiOrigin), so a preview would write real bookings. A typo typed in the dashboard stays a known risk.
describe("wrangler.jsonc: deletion request bindings and the preview API address", () => {
  const cfg = JSON.parse(read("wrangler.jsonc").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (m, s) => s ?? ""));
  const endpoint = read("src/pages/api/delete-request.ts");
  const bindings = [...new Set([...endpoint.matchAll(/\bb\.(DELETION_[A-Z]+)\b/g)].map((m) => m[1]))].sort();
  const mailTo = /export const MAIL_TO = "([^"]+)";/.exec(read("src/lib/deleteRequest.ts"))?.[1];
  test("the endpoint reads exactly the two bindings checked here, and MAIL_TO is declared", () => {
    assert.deepEqual(bindings, ["DELETION_LIMITER", "DELETION_MAIL"]);
    assert.ok(mailTo);
  });
  for (const [env, c] of [["prod", cfg], ["previews", cfg.previews]]) {
    test(`${env}: DELETION_MAIL sends to MAIL_TO only`, () => assert.deepEqual(c.send_email, [{ name: "DELETION_MAIL", destination_address: mailTo }]));
    test(`${env}: DELETION_LIMITER exists with 3 requests / 60 s`, () => {
      assert.deepEqual(c.ratelimits.filter((r) => r.name === "DELETION_LIMITER").map((r) => r.simple), [{ limit: 3, period: 60 }]);
    });
  }
  test("the preview API address is exactly staging", () => assert.equal(cfg.previews.vars.API_ORIGIN, "https://beautica-backend-staging.up.railway.app"));
});

describe("every spec runs on pull requests", () => {
  test("the workflow triggers on PRs to dev and main", () => assert.match(ci, /pull_request:\s*\n\s*branches: \[dev, main\]/));
  for (const f of specs)
    test(`${f} is run by a CI step`, () => {
      const byDefault = !excluded.some((x) => f.includes(x)); // `npm test` runs everything not excluded
      // Named by a step, or in test:static / test:contract (the `site` job runs both; CI pass 2 leaves those out of the e2e pool, where they ran a second time).
      const inSiteScripts = `${pkg.scripts["test:static"]} ${pkg.scripts["test:contract"]}`.includes(`tests/${f}`) && /run: npm run test:(static|contract)\b/.test(ci);
      const explicit = steps.some((s) => s.text.includes(`tests/${f}`)) || inSiteScripts;
      assert.ok(byDefault || explicit, `${f} is excluded from npm test and no step runs it by name`);
    });
  test("`npm test` runs in the e2e job with a browser available", () => {
    const s = steps.find((x) => /run: npm test\b/.test(x.text));
    assert.equal(s?.job, "e2e");
    assert.match(ci, /CHROMIUM_PATH: \/usr\/bin\/google-chrome/);
  });
  test("the slow booking specs run in the e2e_booking job and the rest in e2e; both are matrices whose legs have a job-level cap of 8-15 minutes (CI pass 2: ~4 min legs; the old single 12-minute job was cancelled)", () => {
    const where = (needle) => steps.find((x) => x.text.includes(needle))?.job;
    assert.equal(where("tests/booking-flow.test.mjs"), "e2e");
    assert.equal(where("tests/booking-privacy.test.mjs"), "e2e");
    assert.equal(where("tests/book-salon-wizard.test.mjs"), "e2e_booking");
    assert.equal(where("scripts/lighthouse-ssr.mjs"), "e2e_booking");
    assert.equal(steps.filter((x) => x.job === "e2e_booking" && x.text.includes("tests/book-axe.test.mjs")).length, 2, "axe at 360 and at 768,1280");
    assert.ok(!/needs:.*\bbuild\b/.test(ci.replace(/^\s*#.*$/gm, "")) && !/download-artifact/.test(ci.replace(/^\s*#.*$/gm, "")), "no heavy job needs a build job or an artifact: each builds for itself");
    for (const job of ["e2e", "e2e_booking"]) {
      const cap = (new RegExp(`^  ${job}:\\n[\\s\\S]*?^    timeout-minutes: (\\d+)`, "m").exec(ci) ?? [])[1];
      assert.ok(Number(cap) >= 8 && Number(cap) <= 15, `${job}: job timeout-minutes ${cap}`);
      // the steps of one job add up to less than its cap on a loaded runner (setup ~3 min + the steps' real durations, never all at their 5-minute caps)
      const n = steps.filter((x) => x.job === job && /timeout-minutes/.test(x.text)).length;
      assert.ok(n * 5 <= 80, `${job} has ${n} capped steps`);
    }
  });
  test("every package.json test/check script used by CI exists", () => {
    for (const m of ci.matchAll(/npm run ([\w:-]+)/g)) if (m[1] !== "build") assert.ok(pkg.scripts[m[1]], `ci.yml runs npm run ${m[1]}, missing in package.json`);
  });
  test("the backend-contract and claims-pin specs run in the server-less site job against the checked-out backend, and FAIL when it is absent", () => {
    const s = steps.find((x) => /npm run test:contract/.test(x.text));
    assert.equal(s?.job, "site");
    assert.match(s.text, /REQUIRE_BACKEND: "1"/);
    assert.match(s.text, /BACKEND_DIR: beautica-backend/);
    assert.match(s.text, /steps\.backend\.outcome == 'success'/);
    assert.match(pkg.scripts["test:contract"], /contract-booking-api\.test\.mjs/);
    assert.match(pkg.scripts["test:contract"], /claims-pins\.test\.mjs/);
    assert.match(pkg.scripts["test:contract"], /booking-config\.test\.mjs/);
  });
  test("every step that runs specs, browsers or Lighthouse has a timeout-minutes (<= 5; the npm test step <= 8; the lhci step <= 14)", () => {
    const heavy = steps.filter((s) => /run-tests\.mjs|npm test|lighthouse|lhci|measure-cls|test:contract|test:static/.test(s.text));
    assert.ok(heavy.length >= 8, `found ${heavy.length} heavy steps: the parser is broken`);
    for (const s of heavy) {
      const t = Number(/timeout-minutes:\s*(\d+)/.exec(s.text)?.[1]);
      // npm test (792 tests) takes ~305 s on a runner, just over 5 min: its step allows 8 (PR #30).
      // check-admin --group sample / large (W041): 205 s / 244 s measured; the steps allow 8 / 8 (>= +50 %).
      const limit = /lhci autorun/.test(s.text) ? 14 : /^\s*run: npm test\s*$/m.test(s.text) || /node scripts\/check-admin\.mjs --group sample/.test(s.text) ? 8 : /node scripts\/check-admin\.mjs --group large/.test(s.text) ? 8 : 5; // lhci over 10 pages x 3 runs takes ~5.5 min on a runner; its job allows 15; lighthouse-ssr is split in two steps (3 + 2 pages) to stay within 5
      assert.ok(t >= 1 && t <= limit, `step "${s.text.split("\n")[0]}" has timeout-minutes ${t || "none"}`);
    }
  });
});

describe("audit cycle 1: lint job, fail-open responsive, CLS probe placement", () => {
  const stepsOf = (job) => steps.filter((x) => x.job === job).map((x) => x.text.replace(/^\s*#.*$/gm, ""));
  test("the workflow lint is the `lint` job: no node, no npm, no apt/sudo; the actionlint + zizmor step lives only there", () => {
    const lint = stepsOf("lint").join("\n");
    assert.match(lint, /actionlint/);
    assert.match(lint, /zizmor/);
    assert.ok(!/setup-node|npm |apt-get|sudo/.test(lint), "lint must not install node/npm/apt packages");
    for (const j of new Set(steps.map((x) => x.job))) if (j !== "lint") assert.ok(!/ACTIONLINT_VERSION|ZIZMOR_VERSION/.test(stepsOf(j).join("\n").replace(/^\s*#.*$/gm, "")), `${j} runs the workflow lint`);
  });
  test("no job installs shellcheck (the runner image has it)", () => assert.ok(!/apt-get install[^\n]*shellcheck/.test(ci)));
  test("both CLS probes still run, on different e2e legs (Lighthouse profile: pool-2, stress: pool-1)", () => {
    const cls = stepsOf("e2e").filter((t) => /measure-cls/.test(t));
    assert.equal(cls.length, 2);
    assert.match(cls.find((t) => /--profiles lighthouse/.test(t)), /if: matrix\.shard == 'pool-2'/);
    assert.match(cls.find((t) => /--profiles stress/.test(t)), /if: matrix\.shard == 'pool-1'/);
  });
});

describe("the responsive gate (no horizontal scroll, targets >= 48 px) covers the guide pages", () => {
  test("the check-responsive --routes lists in ci.yml (both halves) have /porady and /porady/yak-obraty-maistra-manikiuru (phase 076: 360 px nav clipping)", () => {
    const routes = [...ci.matchAll(/check-responsive\.mjs --routes (\S+)/g)].flatMap((m) => m[1].split(",")); // the two halves of the `responsive` job
    for (const r of ["/porady", "/porady/yak-obraty-maistra-manikiuru"]) assert.ok(routes.includes(r), `${r} is not in the check-responsive --routes list`);
  });
});

describe("every route is under Lighthouse", () => {
  const routes = (dir, base = "") => readdirSync(join(ROOT, "src/pages", dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "api" ? [] : routes(join(dir, e.name), `${base}/${e.name}`)) : [`${base}/${e.name.replace(/\.(astro|ts)$/, "")}`]);
  // The one deliberate exclusion: /book-steps/* are noindex HTML fragments the booking island fetches (phase 016), not pages; Lighthouse
  // measures the pages that load them. static-build.test.mjs checks the fragment itself (CSP-safe, no <html>/<title>).
  // Non-page endpoints (no HTML, nothing for Lighthouse to measure). Listed by name with a reason so a new page cannot slip past unnoticed.
  // /admin/icon: POST-only category-icon upload form handler (405 for any other method, 303 back to /admin/catalog); its page is /admin/catalog.
  const NON_PAGE_ENDPOINTS = ["/admin/icon"];
  const staticRoutes = routes("").filter((r) => !r.includes("[") && !r.startsWith("/book-steps/") && !NON_PAGE_ENDPOINTS.includes(r)).map((r) => (r === "/index" ? "/index" : r));
  // Catch-all 404 routes ([...rest]) are not pages either: they only re-serve the static /404 page through the middleware so that malformed
  // token paths get the token headers (phase 007). Listed by name so a new catch-all cannot slip past Lighthouse unnoticed; /404 is measured.
  // /admin/[...rest] (phase 039) is the gate's catch-all: the middleware answers its unauthenticated 404 (admin headers); an owner gets a plain 404 too.
  const CATCH_ALL_404 = ["/admin/[...rest]", "/book/cancel/[...rest]", "/c/[...rest]"];
  const catchAll = routes("").filter((r) => r.includes("[..."));
  const dynamicRoutes = routes("").filter((r) => r.includes("[") && !r.includes("[..."));
  const lhciUrls = lhci.ci.collect.url.map((u) => new URL(u).pathname.replace(/\.html$/, ""));
  // /admin (phase 039) sits behind Cloudflare Access, so lhci over dist/ cannot reach it: scripts/lighthouserc-admin.json measures it through the test harness.
  const adminLhci = JSON.parse(read("scripts/lighthouserc-admin.json")).ci;
  const ADMIN_ROUTES = { "/admin/index": "/admin", "/admin/requests": "/admin/requests", "/admin/catalog": "/admin/catalog" };
  for (const r of staticRoutes.filter((x) => ADMIN_ROUTES[x]))
    test(`admin page ${r} is measured by scripts/lighthouserc-admin.json (3 runs, median), and check-admin.mjs runs in CI`, () => {
      assert.ok(adminLhci.collect.url.some((u) => new URL(u).pathname === ADMIN_ROUTES[r]), `${r} has no admin Lighthouse URL`);
      assert.equal(adminLhci.collect.numberOfRuns, 3);
      assert.equal(adminLhci.assert.aggregationMethod, "median");
      for (const group of ["sample", "large"]) {
        const gate = steps.find((x) => x.text.includes(`node scripts/check-admin.mjs --group ${group}`))?.text;
        assert.ok(gate, `no CI step runs scripts/check-admin.mjs --group ${group}`);
        assert.match(gate, new RegExp(`if: matrix\\.shard == 'admin-${group}' && steps\\.subset\\.outputs\\.empty != 'true'`), `the admin gate (${group}) is its own lighthouse leg, skipped only when lh_admin is false`);
        const min = Number(/timeout-minutes:\s*(\d+)/.exec(gate)?.[1]);
        assert.ok(min * 60 >= { sample: 205, large: 244 }[group] * 1.5, `${group}: timeout ${min} min is below the measured time + 50 %`);
      }
      const src = read("scripts/check-admin.mjs");
      assert.match(src, /lighthouserc-admin\.json/);
      assert.match(src, /check-responsive\.mjs/);
      assert.match(src, /check-axe\.mjs/);
    });
  for (const r of staticRoutes.filter((x) => !ADMIN_ROUTES[x]))
    test(`static page ${r} is in lighthouserc.json (3 runs, median)`, () => {
      assert.ok(lhciUrls.includes(r), `${r} has no Lighthouse URL`);
      assert.equal(lhci.ci.collect.numberOfRuns, 3);
      assert.ok(lhci.ci.assert.assertMatrix.some((a) => new RegExp(a.matchingUrlPattern).test(`http://localhost${r}.html`) && a.aggregationMethod === "median"), `${r} matches no median assertion block`);
    });
  // Guide articles (phase 064): /porady/[slug] is prerendered (one file per content-collection entry). A representative set is under Lighthouse
  // (CI time); every guide must still match a median budget block, and a guide that renders ₴ must match the 6-font / 155 KB block.
  const GUIDES = readdirSync(join(ROOT, "src/content/guides/uk")).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));
  const blockFor = (slug) => lhci.ci.assert.assertMatrix.find((a) => new RegExp(a.matchingUrlPattern).test(`http://localhost/porady/${slug}.html`));
  test("the guide articles: a representative set (one with ₴, one without) + the hub are in lighthouserc.json", () => {
    const measured = lhciUrls.filter((u) => u.startsWith("/porady/"));
    assert.ok(measured.length >= 2);
    assert.ok(measured.some((u) => /₴/.test(readFileSync(join(ROOT, `src/content/guides/uk/${u.slice(8)}.md`), "utf8"))), "no guide with ₴ is measured");
    assert.ok(measured.some((u) => !/₴/.test(readFileSync(join(ROOT, `src/content/guides/uk/${u.slice(8)}.md`), "utf8"))), "no guide without ₴ is measured");
  });
  for (const g of GUIDES)
    test(`guide ${g}: matches a median budget block; ₴ guides get the 6-font / 155 KB allowance, the others 4 files / 110 KB`, () => {
      const a = blockFor(g);
      assert.ok(a && a.aggregationMethod === "median", `${g} matches no median assertion block`);
      const hasHryvnia = /₴/.test(readFileSync(join(ROOT, `src/content/guides/uk/${g}.md`), "utf8"));
      assert.equal(a.assertions["resource-summary:font:count"][1].maxNumericValue, hasHryvnia ? 6 : 4);
      assert.equal(a.assertions["resource-summary:font:size"][1].maxNumericValue, hasHryvnia ? 158720 : 112640);
    });
  test("the SSR routes (no built HTML for LHCI) are covered by scripts/lighthouse-ssr.mjs: master, 12-photo rail, salon, sorted view; run in CI with 3 runs", () => {
    assert.deepEqual(dynamicRoutes.sort(), ["/book/[slug]", "/book/cancel/[token]", "/book/s/[slug]", "/c/[token]", "/porady/[slug]", "/r/[token]"]);
    const script = read("scripts/lighthouse-ssr.mjs");
    const pages = JSON.parse(/const PAGES = (\[.*?\]);/.exec(script)[1]);
    assert.ok(pages.some((p) => /^\/book\/[a-z0-9-]+$/.test(p)), "a master page");
    assert.ok(pages.includes("/book/rail-8888"), "the 12-photo rail");
    assert.ok(pages.some((p) => p.startsWith("/book/s/")), "a salon page");
    assert.ok(pages.some((p) => p.includes("?sort=")), "a sorted view");
    assert.ok(pages.some((p) => p.startsWith("/r/")), "the guest review form (phase 019)");
    // CI splits the pages over two steps (each <= 5 min) with LH_PAGES: together they must cover every page of the script, 3 runs each.
    const ciPages = [...ci.matchAll(/LH_PAGES='(\[.*?\])' node scripts\/lighthouse-ssr\.mjs --runs 3/g)].flatMap((m) => JSON.parse(m[1]));
    assert.deepEqual([...ciPages].sort(), [...pages].sort(), "the CI steps cover exactly the pages of lighthouse-ssr.mjs");
    assert.ok(existsSync(join(ROOT, "tests/helpers/mock-api.mjs")));
  });
  test("the only catch-all routes are the listed 404 re-servers (their page, /404, is under Lighthouse)", () => {
    assert.deepEqual(catchAll.sort(), CATCH_ALL_404);
    assert.ok(lhciUrls.includes("/404"));
  });
  test("the /admin catch-all's gated 404 (admin headers, with and without a JWT or actor) is asserted by admin-access.test.mjs", () => {
    const t = read("tests/admin-access.test.mjs");
    assert.match(t, /\/admin\/anything/);
    assert.match(t, /catchAll\(\{ locals: \{\} \}\)\.status, 404/);
    assert.match(t, /Cf-Access-Jwt-Assertion": "forged\.jwt\.value"/);
  });
  test("the guest-cancel token route is measured through its static shell /l/cancel", () => assert.ok(lhciUrls.includes("/l/cancel")));
});

describe("phases 019 / 020 (guest review page, blocked-phone banner) are guarded on every PR", () => {
  test("book-blocked runs in the e2e job as its own step; review-page is excluded from it and runs by name in the e2e_booking job (its own step)", () => {
    for (const f of ["review-page.test.mjs", "book-blocked.test.mjs"]) assert.ok(specs.includes(f), `${f} exists`);
    assert.equal(steps.find((x) => x.text.includes("tests/book-blocked.test.mjs"))?.job, "e2e", "book-blocked has a step of its own in the e2e job");
    assert.equal(excluded.some((x) => "review-page.test.mjs".includes(x)), true, "review-page has a step of its own, so npm test skips it");
    assert.equal(steps.find((x) => /run: npm test\b/.test(x.text))?.job, "e2e");
    assert.equal(steps.find((x) => x.text.includes("tests/review-page.test.mjs"))?.job, "e2e_booking");
  });
  test("the /r/ route is also under the HTML validator and axe (they enumerate the route in their own sources)", () => {
    assert.match(read("tests/ssr-html-valid.test.mjs"), /\/r\//, "ssr-html-valid covers /r/");
    assert.match(read("tests/book-axe.test.mjs"), /\/r\//, "book-axe covers /r/");
  });
  test("lighthouse-ssr fails the build below Perf 90 (README § 8) on every SSR page, /r/ included", () => {
    const script = read("scripts/lighthouse-ssr.mjs");
    assert.match(script, /PERF_MIN = Number\(process\.env\.PERF_MIN \?\? 90\)/);
    assert.match(script, /if \(!\(m\.perf >= PERF_MIN\)\) bad\.push/);
    assert.match(script, /PAGES = \[[^\]]*"\/r\/rv/);
  });
});

describe("phase 018 (legal bump, legal fonts) is guarded on every PR", () => {
  test("legal-bump.test.mjs runs in the server-less site job (npm run test:static, after the build); CI pass 2 leaves it out of the e2e pool (TEST_EXCLUDE) instead of running it twice", () => {
    assert.match(pkg.scripts["test:static"], /tests\/legal-bump\.test\.mjs/);
    assert.equal(steps.find((x) => /npm run test:static/.test(x.text))?.job, "site");
    assert.equal(excluded.some((x) => "legal-bump.test.mjs".includes(x)), true, "legal-bump is excluded from the pool because `site` runs it");
  });
});

describe("W042/W043 (delete-account phone identifier, SMSClub policy facts) are guarded on every PR", () => {
  test("delete-request-account-identifier.test.mjs runs in the server-less site job (npm run test:static), not in the e2e pool", () => {
    assert.match(pkg.scripts["test:static"], /tests\/delete-request-account-identifier\.test\.mjs/);
    assert.equal(steps.find((x) => /npm run test:static/.test(x.text))?.job, "site");
    assert.equal(excluded.some((x) => "delete-request-account-identifier.test.mjs".includes(x)), true);
  });
});

describe("phase 037 (legal pins append-only) is guarded on every PR", () => {
  test("legal-pins-append-only.test.mjs runs in the site job against the fetched base branch and a missing base fails there", () => {
    const st = steps.find((x) => x.text.includes("tests/legal-pins-append-only.test.mjs"));
    assert.equal(st?.job, "site");
    assert.match(st.text, /git fetch --no-tags --depth=1 origin "\$BASE_REF"/);
    assert.match(st.text, /PIN_BASE_REF="origin\/\$BASE_REF"/);
    assert.match(st.text, /REQUIRE_PIN_BASE: "1"/);
    assert.match(st.text, /timeout-minutes:/);
  });
});

describe("phase 021 (privacy 1.4, Telegram section) is guarded on every PR", () => {
  test("privacy-telegram.test.mjs runs after the build in the server-less site job: test:static (dist checks) and test:contract (backend-pinned, REQUIRE_BACKEND)", () => {
    assert.match(pkg.scripts["test:static"], /tests\/privacy-telegram\.test\.mjs/);
    assert.match(pkg.scripts["test:contract"], /tests\/privacy-telegram\.test\.mjs/);
    assert.equal(excluded.some((x) => "privacy-telegram.test.mjs".includes(x)), true, "site runs it (twice: static + contract); the pool does not");
  });
});

describe("phase 053: the build-alerts Worker is guarded on every PR", () => {
  test("build-alerts.test.mjs is in test:static and the site job runs `npm run test:static`", () => {
    assert.match(pkg.scripts["test:static"], /tests\/build-alerts\.test\.mjs/);
    assert.ok(steps.some((s) => s.job === "site" && /run: npm run test:static\b/.test(s.text)), "no site-job step runs test:static");
  });
});

describe("the shared mock backend", () => {
  test("no test clears its request log (POST /__mock/reset): files run concurrently against one mock, a reset deletes the other files' requests (use logMark() + mockLog(filter, mark))", () => {
    const offenders = readdirSync(join(ROOT, "tests")).filter((f) => f.endsWith(".test.mjs") && f !== "ci-wiring.test.mjs" && /__mock\/reset/.test(readFileSync(join(ROOT, "tests", f), "utf8")));
    assert.deepEqual(offenders, []);
  });
});

describe("phase 030: no bearer token in Cloudflare logs", () => {
  test("wrangler.jsonc keeps Workers Logs on but invocation_logs off (they record the full request URL: /c/<token>, /api/ics?c=)", () => {
    const cfg = JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, ""));
    assert.equal(cfg.observability.enabled, true);
    assert.strictEqual(cfg.observability.logs?.invocation_logs, false);
  });
});

describe("media origin per environment", () => {
  test("previews.vars pins MEDIA_ORIGIN to the staging media host; prod vars leave it unset (code default media.beautica.app)", () => {
    const cfg = JSON.parse(read("wrangler.jsonc").replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*/g, (m, s) => s ?? ""));
    assert.equal(cfg.previews.vars.MEDIA_ORIGIN, "https://media-staging.beautica.app");
    assert.ok(!("MEDIA_ORIGIN" in cfg.vars));
  });
});

describe("phase 032: the Lighthouse script budget of every built page is checked against the built output", () => {
  // The lhci static server gzips; a request costs ~432 B of headers on top (measured: /l/cancel-confirmed 8140 B gz + 8 requests = 11593 B transferred, (11593-8140)/8 = 432).
  // The estimate is gz + 432 B/request, never above the real transfer, so a page over its cap here is over it in lhci too.
  const dist = join(ROOT, "dist/client");
  const scriptsOf = (rel) => {
    const seen = new Set();
    const walk = (p) => {
      if (seen.has(p)) return;
      seen.add(p);
      for (const m of readFileSync(join(dist, p), "utf8").matchAll(/(?:from|import)\s*["'](\.\/[^"']+\.js)["']/g)) walk(`/_astro/${m[1].slice(2)}`);
    };
    for (const m of readFileSync(join(dist, rel), "utf8").matchAll(/<script[^>]*\ssrc="(\/[^"]+\.js)"/g)) walk(m[1]);
    return [...seen];
  };
  const cap = (url) => {
    const caps = lhci.ci.assert.assertMatrix.filter((a) => new RegExp(a.matchingUrlPattern).test(url)).map((a) => a.assertions["resource-summary:script:size"][1].maxNumericValue);
    return caps.length ? Math.min(...caps) : undefined;
  };
  for (const url of lhci.ci.collect.url) {
    const rel = new URL(url).pathname;
    test(`${rel}: estimated script transfer fits its lighthouserc cap`, () => {
      assert.ok(existsSync(join(dist, rel)), `${rel} is not built: run npm run build first`);
      const files = scriptsOf(rel);
      const est = files.reduce((n, f) => n + gzipSync(readFileSync(join(dist, f))).length + 432, 0);
      const c = cap(url);
      assert.ok(c !== undefined, `${rel} has no script:size cap`);
      assert.ok(est <= c, `${rel}: ${files.length} scripts, ~${est} B transferred > cap ${c} B (give the page its own assert entry with a measured _comment)`);
    });
  }
  test("/l/cancel-confirmed has its own assert entry (calendar block on top of the cancel page), not the shared 5120 block", () => {
    const own = lhci.ci.assert.assertMatrix.filter((a) => new RegExp(a.matchingUrlPattern).test("http://localhost/l/cancel-confirmed.html"));
    assert.equal(own.length, 1);
    assert.match(own[0].matchingUrlPattern, /cancel-confirmed/);
    assert.ok(own[0].assertions["resource-summary:script:size"][1].maxNumericValue > 5120);
    assert.match(own[0]._comment, /gz/);
  });
});

describe("phase 073: one shared image-LCP assertion at 2000 ms, no TEMPORARY leftovers", () => {
  const imagePages = ["index", "dlia-kliientiv", "dlia-maistriv"].map((p) => `http://localhost/${p}.html`);
  const lcpOf = (a) => a.assertions["largest-contentful-paint"];
  test("exactly one assert entry covers index, dlia-kliientiv and dlia-maistriv, and it is the only one for each", () => {
    for (const u of imagePages) assert.equal(lhci.ci.assert.assertMatrix.filter((a) => new RegExp(a.matchingUrlPattern).test(u)).length, 1, u);
    const shared = lhci.ci.assert.assertMatrix.filter((a) => imagePages.every((u) => new RegExp(a.matchingUrlPattern).test(u)));
    assert.equal(shared.length, 1);
    assert.equal(shared[0].aggregationMethod, "median");
  });
  test("its LCP budget is error / 2000 ms (the 2100 / 2200 ms exceptions are gone)", () => {
    const shared = lhci.ci.assert.assertMatrix.find((a) => imagePages.every((u) => new RegExp(a.matchingUrlPattern).test(u)));
    assert.deepEqual(lcpOf(shared), ["error", { maxNumericValue: 2000 }]);
  });
  test("no LCP assertion anywhere is above 2000 ms and no entry or comment says TEMPORARY", () => {
    for (const a of lhci.ci.assert.assertMatrix) assert.ok(lcpOf(a)[1].maxNumericValue <= 2000, a.matchingUrlPattern);
    assert.ok(!/TEMPORARY/i.test(JSON.stringify(lhci)), "lighthouserc.json still says TEMPORARY (reword the phase-073 _comment)");
  });
  test("the lighthouse job prints the per-URL medians even after a red lhci step", () => {
    const s = steps.find((x) => x.job === "lighthouse" && /lhci-medians\.mjs/.test(x.text));
    assert.ok(s, "no lhci-medians step in the lighthouse job");
    assert.match(s.text, /if: always\(\)/);
  });
});

// Phase 087: check-admin.mjs is run for real in a temp dir; the harness, check-responsive, check-axe and `npx` are stubs that log their calls.
describe("check-admin Lighthouse warm-up", () => {
  const gate = (group, { warm = 0, autorun = 0, args = [] } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "check-admin-"));
    try {
      mkdirSync(join(dir, "scripts"));
      writeFileSync(join(dir, "scripts/render-admin.mjs"), `import { createServer } from "node:http";\ncreateServer((q, r) => r.end()).listen(Number(process.argv[3]), "127.0.0.1");\n`);
      for (const f of ["check-responsive.mjs", "check-axe.mjs"]) writeFileSync(join(dir, "scripts", f), "");
      writeFileSync(join(dir, "npx"), `#!${process.execPath}\nconst a = process.argv.slice(2);\nrequire("node:fs").appendFileSync(${JSON.stringify(join(dir, "calls"))}, JSON.stringify(a) + "\\n");\nprocess.exit(a.includes("collect") ? ${warm} : ${autorun});\n`, { mode: 0o755 });
      const r = spawnSync(process.execPath, [join(ROOT, "scripts/check-admin.mjs"), "--group", group, ...args], { cwd: dir, encoding: "utf8", timeout: 30_000, env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}` } });
      const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
      return { status: r.status, stderr: r.stderr, calls };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const pathOf = (arg) => arg.slice(arg.indexOf("=") + 1).replace(/^http:\/\/127\.0\.0\.1:\d+/, "");
  for (const [group, pages] of [["sample", ["/admin", "/admin/requests", "/admin/catalog"]], ["large", ["/admin/requests", "/admin/catalog", "/admin/catalog?open=GEN_0001"]]])
    test(`${group}: one 1-run collect on the first page, then autorun with all pages`, () => {
      const { status, calls } = gate(group);
      assert.equal(status, 0);
      assert.deepEqual(calls.map((c) => c[2]), ["collect", "autorun"]);
      const [warm, auto] = calls;
      assert.ok(warm.includes("--numberOfRuns=1") && warm.includes("--config=scripts/lighthouserc-admin.json"));
      assert.deepEqual(warm.filter((a) => a.startsWith("--url=")).map(pathOf), [pages[0]]);
      assert.deepEqual(auto.filter((a) => a.startsWith("--collect.url=")).map(pathOf), pages);
      assert.equal(warm.at(-1).slice("--url=".length), auto.find((a) => a.startsWith("--collect.url=")).slice("--collect.url=".length));
    });
  test("a failing warm-up warns and the gate still passes when autorun passes", () => {
    const { status, stderr } = gate("large", { warm: 1 });
    assert.equal(status, 0);
    assert.match(stderr, /WARN warm-up/);
  });
  test("a failing autorun fails the gate, after a good or a failed warm-up", () => {
    assert.equal(gate("large", { autorun: 1 }).status, 1);
    assert.equal(gate("large", { warm: 1, autorun: 1 }).status, 1);
  });
  test("--no-lighthouse runs no warm-up", () => assert.deepEqual(gate("large", { args: ["--no-lighthouse"] }).calls, []));
});
