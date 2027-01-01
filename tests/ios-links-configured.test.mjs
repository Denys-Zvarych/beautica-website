// Phase 078 (W3/W5): the CONFIGURED iOS branch, on dist-ios-fixture/ (scripts/build-ios-fixture.mjs: fixture teamId + appStoreId).
// Also pins that the normal build (empty config) ships no AASA file. Runs in `npm run test:static` after the fixture build.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { FIXTURE, buildIosFixture } from "../scripts/build-ios-fixture.mjs";

const FIX = join(ROOT, "dist-ios-fixture", "client");
const AASA = join(".well-known", "apple-app-site-association");
const DEPLOY_CFG = join(ROOT, ".wrangler", "deploy", "config.json"); // where `wrangler dev` / `deploy` find the last build
const SENTINEL = '{"configPath":"../../dist/server/wrangler.json","sentinel":true}\n';
const readCfg = () => (existsSync(DEPLOY_CFG) ? readFileSync(DEPLOY_CFG, "utf8") : null);
const PAGES = ["/index.html", "/dlia-kliientiv.html", "/dlia-maistriv.html", "/l/invite.html", "/l/booking.html", "/l/review.html"];

describe("configured iOS (fixture build)", () => {
  // Always a fresh build of the fixture (never a stale dist-ios-fixture); it touches no tracked file.
  // A sentinel stands in for the config during the build, so the check cannot pass on a leftover fixture pointer.
  let cfgAfter;
  before(() => {
    const original = readCfg();
    mkdirSync(dirname(DEPLOY_CFG), { recursive: true });
    writeFileSync(DEPLOY_CFG, SENTINEL);
    try {
      assert.equal(buildIosFixture({ stdio: "ignore" }), 0, "fixture build failed");
      cfgAfter = readCfg();
    } finally {
      if (original === null) rmSync(DEPLOY_CFG, { force: true });
      else writeFileSync(DEPLOY_CFG, original);
    }
  });
  test("fixture build exists", () => assert.ok(existsSync(join(FIX, "index.html"))));
  test("the deploy config points where it did before the fixture build", () => assert.equal(cfgAfter, SENTINEL));

  for (const page of PAGES)
    test(`${page}: real App Store link, no «Скоро»`, () => {
      const html = readFileSync(join(FIX, page), "utf8");
      assert.ok(html.includes(`https://apps.apple.com/app/id${FIXTURE.appStoreId}`), "App Store href");
      assert.ok(html.includes("Завантажити в App Store"));
      // Token routes (/l/*) carry no analytics by design (same as their Play link): the event only exists on the public pages.
      const tracked = /<a[^>]*data-event="store_click"[^>]*data-store="app_store"/.test(html);
      assert.equal(tracked, !page.startsWith("/l/"), "store_click on public pages only");
      assert.ok(!html.includes("Скоро в App Store"));
    });

  test("the burger menu on / has both store buttons (placement menu) and the 8 px gap rule between them (W102 D2)", () => {
    const html = readFileSync(join(FIX, "index.html"), "utf8");
    const menu = /<details\b[^>]*\bclass="menu"[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
    const stores = [...menu.matchAll(/<a\b[^>]*data-placement="menu"[^>]*>/g)].map((m) => /data-store="(\w+)"/.exec(m[0])?.[1]).sort();
    assert.deepEqual(stores, ["app_store", "google_play"]);
    assert.ok(html.includes(".menu-dl .dl .cta + .cta{margin-top:var(--vt-space-xs)}"), "D2 rule missing from the page");
  });

  test("AASA file is built, is JSON and lists the prod app id", () => {
    const f = join(FIX, AASA);
    assert.ok(existsSync(f), "AASA present");
    const j = JSON.parse(readFileSync(f, "utf8"));
    assert.ok(j.applinks.details[0].appIDs.includes(`${FIXTURE.teamId}.com.beautica.app`));
  });
});

describe("normal build (empty teamId)", { skip: JSON.parse(readFileSync(join(ROOT, "src/data/ios-app.json"), "utf8")).teamId !== "" && "teamId is configured" }, () => {
  test("dist/client exists (run `npm run build`)", () => assert.ok(existsSync(join(ROOT, "dist", "client", "index.html"))));
  test("no AASA file in the build", () => assert.equal(existsSync(join(ROOT, "dist", "client", AASA)), false));
});

describe("the fixture never leaks into tracked or source-controlled files", () => {
  test("src/data/ios-app.json and public/.well-known hold no fixture value", () => {
    const files = [join(ROOT, "src/data/ios-app.json")];
    const wk = join(ROOT, "public", ".well-known");
    if (existsSync(wk)) for (const n of readdirSync(wk)) files.push(join(wk, n));
    for (const f of files)
      for (const v of [FIXTURE.teamId, FIXTURE.appStoreId]) assert.ok(!readFileSync(f, "utf8").includes(v), `${f} holds ${v}`);
  });
});

describe("BEAUTICA_IOS_APP_CONFIG is refused in CI builds without the fixture flag", () => {
  const cfg = (extra) => spawnSync(process.execPath, ["node_modules/astro/bin/astro.mjs", "build", "--outDir", "dist-ios-guard"], {
    cwd: ROOT, encoding: "utf8", timeout: 60_000,
    env: { ...process.env, BEAUTICA_IOS_APP_CONFIG: join(ROOT, "src/data/ios-app.json"), CI: "1", ...extra },
  });
  test("CI=1 + the override, no flag: non-zero exit and the clear message (fails at config load)", () => {
    const r = cfg({ BEAUTICA_IOS_FIXTURE_BUILD: "" });
    assert.notEqual(r.status, 0);
    assert.match(`${r.stdout}${r.stderr}`, /BEAUTICA_IOS_APP_CONFIG is set in a CI build/);
    assert.equal(existsSync(join(ROOT, "dist-ios-guard")), false);
  });
});
