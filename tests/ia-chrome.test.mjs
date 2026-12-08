// Phase 069 shared chrome (WEB-85 header tabs, WEB-86 footer v2, WEB-87 deep closing band). HTTP + source level: no browser, no network
// (the pixel layout of the tab row is in tests/header-showcase.test.mjs). Copy comes from uk.json, never retyped.
// TODO(070): add «Клієнтам» (/dlia-kliientiv) to EXPECTED_TABS and the footer «Розділи» group when that route exists; the tests then fail until both are updated.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();

const LEGAL = ["/privacy", "/terms", "/delete-account", "/support"];
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
const strip = (s) => decode(s.replace(/<[^>]+>/g, ""));
const section = (html, tag) => (new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`).exec(html) ?? [""])[0];

// href, label, current for each <a> inside <nav ...> of a block
const links = (block) =>
  [...block.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: /href="([^"]*)"/.exec(m[1])?.[1],
    current: /aria-current="page"/.test(m[1]),
    label: strip(m[2]),
    attrs: m[1],
  }));

const EXPECTED_TABS = [
  { href: "/", label: uk.nav.home },
  { href: "/dlia-maistriv", label: `${uk.nav.masters} ${uk.nav.mastersMore}` },
  { href: "/porady", label: uk.guides.navGuides },
];

async function html(path) {
  const r = await rawRequest(path);
  assert.equal(r.status, 200, `${path} -> ${r.status}`);
  return r.body;
}

const guideRoutes = async () => {
  const hub = await html("/porady");
  return [...new Set([...hub.matchAll(/href="(\/porady\/[a-z0-9-]+)"/g)].map((m) => m[1]))];
};

// route -> href of the tab that must be current (undefined = none)
async function routeTable() {
  const guides = await guideRoutes();
  assert.ok(guides.length >= 1, "no guide links on /porady");
  return [
    ["/", "/"],
    ["/dlia-maistriv", "/dlia-maistriv"],
    ["/porady", "/porady"],
    ...guides.map((g) => [g, "/porady"]),
    ...LEGAL.map((p) => [p, undefined]),
  ];
}

describe("WEB-85 header tabs: same tab list on every page with a header", () => {
  test("every header route renders exactly the site tabs in order, one header, no hamburger, store chip present", async () => {
    for (const [path] of await routeTable()) {
      const body = await html(path);
      assert.equal((body.match(/<header class="site-header[ "]/g) ?? []).length, 1, `${path}: site header count`);
      const header = section(body, "header");
      const nav = section(header, "nav");
      assert.match(nav, /aria-label="Основна навігація"/, `${path}: nav label`);
      assert.deepEqual(links(nav).map(({ href, label }) => ({ href, label })), EXPECTED_TABS, `${path}: tab list`);
      assert.doesNotMatch(header, /<button/, `${path}: hamburger/button in header`);
      assert.match(header, /class="[^"]*\bhdr-btn\b[^"]*"[^>]*href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.beautica\.app"/, `${path}: store button`);
      assert.doesNotMatch(header, /hdr-cta/, `${path}: old a.hdr-cta is gone`);
    }
  });

  test("the «і салонам» tail is its own span (hidden below 600 px) and only on the masters tab", async () => {
    const nav = section(section(await html("/"), "header"), "nav");
    assert.equal((nav.match(/class="seg-more"/g) ?? []).length, 1);
    assert.match(nav, /Майстрам<span class="seg-more"[^>]*>&nbsp;і салонам<\/span>/);
  });

  test("aria-current: «Головна» on /, «Майстрам» on /dlia-maistriv, «Поради» on /porady and every guide, none on legal pages", async () => {
    for (const [path, expected] of await routeTable()) {
      const current = links(section(section(await html(path), "header"), "nav")).filter((l) => l.current).map((l) => l.href);
      assert.deepEqual(current, expected ? [expected] : [], `${path}: aria-current tabs`);
    }
  });
});

describe("WEB-86 footer v2: one card, two groups, mailto, no headings, no store link", () => {
  const FOOTER_ROUTES = ["/", "/dlia-maistriv", "/porady", ...LEGAL];
  const PAGES = [["/", uk.footer.home], ["/dlia-maistriv", uk.footer.forMasters], ["/porady", uk.footer.guides]]; // TODO(070): + clients
  const HELP = [["/support", uk.footer.supportLink], ["/delete-account", uk.footer.deleteAccount], ["/privacy", uk.footer.privacy], ["/terms", uk.footer.terms]];

  test("groups «Розділи» and «Допомога» list their routes in order", async () => {
    for (const path of FOOTER_ROUTES) {
      const footer = section(await html(path), "footer");
      assert.equal((footer.match(/<footer[\s>]/g) ?? []).length, 1);
      assert.match(footer, /<nav class="ft-nav" aria-label="Підвал"/, `${path}: nav label`);
      const groups = [...footer.matchAll(/<div class="ft-grp"[^>]*>([\s\S]*?)<\/ul>/g)].map((m) => m[1]);
      assert.equal(groups.length, 2, `${path}: group count`);
      const heads = groups.map((g) => strip(/<p class="ft-h"[^>]*>([\s\S]*?)<\/p>/.exec(g)[1]));
      assert.deepEqual(heads, [uk.footer.groupPages, uk.footer.groupHelp], `${path}: group titles`);
      const rows = groups.map((g) => links(g).map(({ href, label }) => [href, label]));
      assert.deepEqual(rows, [PAGES, HELP], `${path}: rows`);
    }
  });

  test("group titles are <p> bound by aria-labelledby; the footer has no h1-h6", async () => {
    for (const path of FOOTER_ROUTES) {
      const footer = section(await html(path), "footer");
      assert.doesNotMatch(footer, /<h[1-6][\s>]/, `${path}: heading in footer`);
      assert.match(footer, /<p class="ft-h" id="ft-pages"[^>]*>/);
      assert.match(footer, /<p class="ft-h" id="ft-help"[^>]*>/);
      assert.match(footer, /<ul aria-labelledby="ft-pages"/);
      assert.match(footer, /<ul aria-labelledby="ft-help"/);
    }
  });

  test("support mailto line: mailLead + one mailto: link to site.supportEmail", async () => {
    for (const path of FOOTER_ROUTES) {
      const footer = section(await html(path), "footer");
      const mailto = links(footer).filter((l) => l.href?.startsWith("mailto:"));
      assert.deepEqual(mailto.map((l) => [l.href, l.label]), [[`mailto:${uk.site.supportEmail}`, uk.site.supportEmail]], `${path}: mailto links`);
      assert.ok(strip(footer).includes(uk.footer.mailLead), `${path}: mail lead`);
    }
  });

  test("tagline and copyright render; the footer has no store link (the closing band sells the app)", async () => {
    for (const path of FOOTER_ROUTES) {
      const footer = section(await html(path), "footer");
      assert.ok(strip(footer).includes(uk.footer.tagline), `${path}: tagline`);
      assert.ok(strip(footer).includes(uk.footer.rights.replace("{year}", String(new Date().getFullYear()))), `${path}: copyright`);
      assert.doesNotMatch(footer, /play\.google\.com|store_click|app-store|Google Play/i, `${path}: store link in footer`);
    }
  });

  test("footer aria-current follows footerCurrent: the row of the current section («Поради» on /porady and every guide), none on legal pages", async () => {
    const routes = [...FOOTER_ROUTES, ...(await guideRoutes())];
    const expected = { "/": "/", "/dlia-maistriv": "/dlia-maistriv", "/porady": "/porady" };
    for (const path of routes) {
      const want = expected[path] ?? (path.startsWith("/porady/") ? "/porady" : undefined);
      const current = links(section(await html(path), "footer")).filter((l) => l.current).map((l) => l.href);
      assert.deepEqual(current, want ? [want] : [], `${path}: footer aria-current`);
    }
  });
});

describe("D10 no symlinks in src/assets/app", () => {
  test("every entry under src/assets/app/** is a real file or directory (lstat), never a symlink", () => {
    const walk = (dir) =>
      readdirSync(dir).flatMap((name) => {
        const p = join(dir, name);
        const st = lstatSync(p);
        return st.isSymbolicLink() ? [p] : st.isDirectory() ? walk(p) : [];
      });
    assert.deepEqual(walk(join(ROOT, "src/assets/app")), []);
  });
});

describe("WEB-87 closing band", () => {
  const src = readFileSync(join(ROOT, "src/components/CtaBand.astro"), "utf8");

  // No page renders tone="deep" yet (070-072 compose it), so the deep face is guarded at component level. Remove this note and render it from the pages when they land.
  test("copy: band.title is «Beautica — безкоштовно в Google Play» with a no-break space before «Google Play»", () => {
    assert.equal(uk.band.title, "Beautica — безкоштовно в Google Play");
  });

  test("deep tone markup: section.cta-band.deep named by its h2, copy + download row (cta, light tone, no caption)", () => {
    assert.match(src, /tone\?: "deep"/);
    assert.match(src, /<section class="cta-band deep" aria-labelledby=\{id\}>/);
    assert.match(src, /<h2 class="t-h2" id=\{id\}>\{title\}<\/h2>/);
    assert.match(src, /<DownloadGroup cta tone="light" caption=\{false\} placement=\{placement\} \/>/);
  });

  test("deep tone screens: at most two, decorative (aria-hidden wrapper, alt=\"\")", () => {
    assert.match(src, /shots\.slice\(0, 2\)/);
    assert.match(src, /<div class="phones" aria-hidden="true">/);
    assert.match(src, /<ShotFrame src=\{src\} alt="" width=\{220\} \/>/);
  });

  test("DownloadGroup cta mode renders the Google Play button and the «Скоро в App Store» label (light tone = cream)", () => {
    const dl = readFileSync(join(ROOT, "src/components/DownloadGroup.astro"), "utf8");
    assert.match(dl, /<CtaButton icon="google-play" tone=\{tone\} href=\{PLAY_STORE_URL\}/);
    assert.match(dl, /<span class:list=\{\["soon", \{ light: tone === "light" \}\]\}><Icon name="app-store" \/>\{t\("index\.soonAppStore"\)\}<\/span>/);
    assert.equal(uk.index.soonAppStore, "Скоро в App Store");
  });

  test("no props = the guide band, unchanged: NeuCard band, h2.vt-heading, two chips (Google Play link + «Скоро в App Store» label) on /porady and a guide", async () => {
    for (const path of ["/porady", (await guideRoutes())[0]]) {
      const body = await html(path);
      const band = /<section class="cta-band"[^>]*aria-labelledby="(h-cta2?)"[\s\S]*?<\/section>/.exec(body)?.[0];
      assert.ok(band, `${path}: guide band missing`);
      assert.doesNotMatch(band, /cta-band deep|t-h2|phones/, `${path}: deep face leaked into the guide band`);
      assert.match(band, /class="neu-card[^"]*\bband\b/, `${path}: NeuCard band`);
      assert.match(band, /<h2 class="vt-heading"/);
      assert.match(band, /<ul class="chips"/);
      assert.equal((band.match(/<li\b/g) ?? []).length, 2, `${path}: two chips`);
      const gp = links(band).filter((l) => /play\.google\.com/.test(l.href ?? ""));
      assert.equal(gp.length, 1, `${path}: one Google Play link`);
      assert.match(gp[0].attrs, /data-placement="guide"/);
      assert.ok(strip(band).includes(uk.index.soonAppStore));
    }
  });
});
