// Phase 078 (WEB-13, WEB-D07): App Store link builder, badge contract on the built HTML, AASA headers/redirects. No server, no network.
// Runs in `npm run test:static` (needs `npm run build` for the dist checks). Env HEADERS_FILE / REDIRECTS_FILE point the
// checks at a mutated copy (falsification only). Path parity with AndroidManifest.xml is NOT checked: beautica-mobile is a separate repo, absent in website CI.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "./helpers/env.mjs";

import { buildAppStoreUrl as appStoreUrl } from "../src/lib/appStoreUrl.ts";

describe("appStoreUrl()", () => {
  test("empty id -> null (badge stays «Скоро»)", () => assert.equal(appStoreUrl(""), null));
  test("digits -> the App Store listing URL", () => assert.equal(appStoreUrl("1234567890"), "https://apps.apple.com/app/id1234567890"));
  for (const bad of ["123?x=1", "javascript:alert(1)", "id123", "12 3", "123/../x", "١٢٣", "123\n", " 123"])
    test(`non-digit id ${JSON.stringify(bad)} throws`, () => assert.throws(() => appStoreUrl(bad), /digits only/));
});

const DIST = join(ROOT, "dist", "client");
const configured = JSON.parse(readFileSync(join(ROOT, "src/data/ios-app.json"), "utf8")).appStoreId !== "";
const htmlFiles = [];
(function walk(d) {
  if (!existsSync(d)) return;
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".html")) htmlFiles.push(p);
  }
})(DIST);
const rel = (p) => "/" + relative(DIST, p);
const PLAY = "play.google.com/store/apps/details?id=com.beautica.app";

describe("App Store badge on the built pages (empty appStoreId)", { skip: configured && "appStoreId is configured: the badge is a link" }, () => {
  test("dist/client exists (run `npm run build`)", () => assert.ok(htmlFiles.length > 0));

  test("no page links to apps.apple.com", () => {
    const hits = htmlFiles.filter((f) => readFileSync(f, "utf8").includes("apps.apple.com")).map(rel);
    assert.deepEqual(hits, []);
  });

  for (const page of ["/index.html", "/dlia-kliientiv.html", "/dlia-maistriv.html", "/l/invite.html", "/l/booking.html", "/l/review.html"])
    test(`${page} shows «Скоро в App Store» next to the Play link`, () => {
      const html = readFileSync(join(DIST, page), "utf8");
      assert.ok(html.includes(PLAY), "Play link present");
      assert.ok(html.includes("Скоро в App Store"));
      assert.ok(!html.includes("Завантажити в App Store"));
    });

  test("every page with the «Завантажити в Google Play» badge also carries the «Скоро» badge", () => {
    const missing = htmlFiles.filter((f) => { const h = readFileSync(f, "utf8"); return h.includes("Завантажити в Google Play") && !h.includes("Скоро в App Store"); }).map(rel);
    assert.deepEqual(missing, []);
  });
});

/** public/_headers: { "/path": ["Name: value", ...] } for the blocks of one path rule. */
function headerBlocks(file) {
  const out = {};
  let cur = null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\s*#/.test(line) || !line.trim()) continue;
    if (/^\S/.test(line)) cur = out[line.trim()] = [];
    else if (cur) cur.push(line.trim());
  }
  return out;
}
const AASA = "/.well-known/apple-app-site-association";

describe("AASA serving rules (Apple's CDN needs JSON, a short cache and no redirect)", () => {
  const headers = headerBlocks(process.env.HEADERS_FILE ?? join(ROOT, "public/_headers"));
  const redirects = readFileSync(process.env.REDIRECTS_FILE ?? join(ROOT, "public/_redirects"), "utf8")
    .split("\n").filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => l.trim().split(/\s+/));

  test("_headers has a rule for the AASA path", () => assert.ok(headers[AASA]));
  test("AASA is served as Content-Type: application/json", () => assert.ok(headers[AASA]?.includes("Content-Type: application/json")));
  test("AASA is cached Cache-Control: public, max-age=300", () => assert.ok(headers[AASA]?.includes("Cache-Control: public, max-age=300")));
  test("AASA rule is exact (no wildcard that could shadow other paths)", () => assert.deepEqual(headers[AASA]?.length, 2));

  test("_redirects has no rule whose source matches the AASA path", () => {
    const toRe = (s) => new RegExp("^" + s.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:[A-Za-z_]+/g, "[^/]+") + "$");
    const hits = redirects.filter(([from]) => toRe(from).test(AASA)).map((r) => r.join(" "));
    assert.deepEqual(hits, []);
  });
});
