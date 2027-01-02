// "Open in app" Android package (WEB-12/WEB-13). No server, no browser, no network. Runs in `npm run test:static`.
// The intent:// links on /l/* must name the package Android App Links verify, or Chrome opens a Play-Store dead end:
//   1. APP_PACKAGE (src/lib/appLinks.ts) == package_name in public/.well-known/assetlinks.json
//   2. APP_PACKAGE == the mobile prod applicationId (android/app/build.gradle.kts, when the mobile repo is checked out)
//   3. the pinned literal `com.beautica.app` still holds (so a matching drift of all sources is caught too)
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { siblingPath, mobileGate } from "./helpers/backend.mjs";

const PINNED = "com.beautica.app";
const read = (rel) => readFileSync(process.env.APP_LINKS_TS && rel.endsWith("appLinks.ts") ? process.env.APP_LINKS_TS : join(ROOT, rel), "utf8");
const appPackage = /export const APP_PACKAGE = "([^"]+)"/.exec(read("src/lib/appLinks.ts"))?.[1];
const gradle = siblingPath("../beautica-mobile/android/app/build.gradle.kts");

describe("open-in-app Android package", () => {
  test("APP_PACKAGE is declared", () => assert.ok(appPackage, "APP_PACKAGE constant not found in src/lib/appLinks.ts"));

  test("APP_PACKAGE == pinned production package", () => assert.equal(appPackage, PINNED));

  test("APP_PACKAGE == assetlinks.json package_name", () => {
    const links = JSON.parse(read("public/.well-known/assetlinks.json"));
    const names = links.filter((l) => l.target?.namespace === "android_app").map((l) => l.target.package_name);
    assert.deepEqual(names, [appPackage]);
  });

  test("APP_PACKAGE == mobile prod applicationId", { skip: !mobileGate(gradle) && "beautica-mobile not checked out: package pinned above" }, () => {
    const g = readFileSync(gradle, "utf8");
    const prod = /val prodApplicationId = "([^"]+)"/.exec(g)?.[1];
    assert.match(g, /applicationId = prodApplicationId/, "defaultConfig no longer uses prodApplicationId");
    assert.equal(prod, appPackage);
  });
});

// The Play listing URL has ONE source (PLAY_STORE_URL, derived from APP_PACKAGE): no second hard-coded copy in src/ or in the built HTML.
const walk = (dir, ext) => (existsSync(dir) ? readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f), ext) : f.endsWith(ext) ? [join(dir, f)] : [])) : []);

describe("Play store link single source", () => {
  test("PLAY_STORE_URL is derived from APP_PACKAGE", () => {
    assert.match(read("src/lib/appLinks.ts"), /export const PLAY_STORE_URL = `https:\/\/play\.google\.com\/store\/apps\/details\?id=\$\{APP_PACKAGE\}`;/);
  });

  test("no other file in src/ hard-codes play.google.com", () => {
    const hits = walk(join(ROOT, "src"), "").filter((f) => !f.endsWith("src/lib/appLinks.ts") && /play\.google\.com/.test(readFileSync(f, "utf8")));
    assert.deepEqual(hits, []);
  });

  test("every play.google.com URL in the built HTML equals the constant", { skip: !existsSync(join(ROOT, "dist/client")) && "dist/client missing: npm run build" }, () => {
    const expected = `https://play.google.com/store/apps/details?id=${appPackage}`;
    let seen = 0;
    for (const f of walk(join(ROOT, "dist/client"), ".html")) {
      for (const m of readFileSync(f, "utf8").matchAll(/https:\/\/play\.google\.com[^"'<\s\\]*/g)) {
        seen++;
        assert.equal(m[0].replace(/&amp;/g, "&"), expected, f);
      }
    }
    assert.ok(seen >= 4, `expected Play links on /, /l/booking, /l/review, /l/invite, found ${seen}`);
  });
});

// Phase 108 D7: a link the site serves (backend mails point at it) that the app's manifest does not claim no longer opens the app.
// One way only: a new link in the app does not turn website PRs red. /l/cancel shells are web-only on purpose (guest cancel, WEB-12/13).
describe("app links: every linked route of the site is in AndroidManifest.xml", () => {
  const linked = read("public/_redirects")
    .split("\n")
    .map((l) => l.trim().split(/\s+/))
    .filter(([from, to, status]) => from?.startsWith("/") && status === "200" && to !== "/l/cancel")
    .map(([from]) => from);
  const manifest = siblingPath("../beautica-mobile/android/app/src/main/AndroidManifest.xml");

  test("the site serves the app-linked routes", () => assert.ok(linked.length >= 3, `found ${linked.join(", ")}`));

  test("each one starts with a verified https pathPrefix of the manifest", (t) => {
    if (!mobileGate(manifest)) {
      console.warn("::warning::beautica-mobile not checkable: app link paths NOT compared with AndroidManifest.xml");
      return t.skip("beautica-mobile not readable: app link paths not compared");
    }
    const xml = readFileSync(manifest, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    const prefixes = [...xml.matchAll(/<intent-filter\s+android:autoVerify="true">[\s\S]*?<\/intent-filter>/g)]
      .flatMap(([filter]) => [...filter.matchAll(/<data\s[^>]*?\/>/g)])
      .filter(([data]) => /android:scheme="https"/.test(data))
      .flatMap(([data]) => /android:pathPrefix="([^"]+)"/.exec(data)?.[1] ?? []);
    const missing = linked.filter((route) => !prefixes.some((p) => route.split(":")[0].startsWith(p)));
    assert.deepEqual(missing, [], `manifest prefixes: ${prefixes.join(", ")}`);
  });
});
