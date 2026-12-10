// Checks on the built output (dist/client), no server needed: CSP-safe markup, size budgets that Lighthouse cannot see
// (CSS is inlined, so its resource-summary is 0), and the two copies of the security headers staying in sync.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";
import { ROOT, IMAGE_LCP_PAGES } from "./helpers/env.mjs";
import { UMAMI_SCRIPT_SRC, UMAMI_HOST_URL, UMAMI_WEBSITE_ID, UMAMI_DOMAINS, CF_BEACON_SRC, CF_BEACON_TOKEN } from "../src/config/analytics.mjs";

const DIST = join(ROOT, "dist", "client");
assert.ok(existsSync(DIST), "dist/client is missing: run `npm run build` first");

const allHtml = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith(".html")) allHtml.push(p);
  }
})(DIST);
// /book-steps/* are HTML fragments the booking island fetches (phase 016), not pages: no head, no fonts, one JSON data block. Checked on their own below.
const FRAGMENT = "/book-steps/salon.html";
const htmlFiles = allHtml.filter((f) => !f.endsWith(FRAGMENT));
const name = (p) => "/" + relative(DIST, p);
const gz = (buf) => gzipSync(buf, { level: 9 }).length;
const KB = 1024;

// Phase 073: so do /, /dlia-kliientiv, /dlia-maistriv (IMAGE_LCP_PAGES in helpers/env.mjs).
      // Guide articles (phase 064): one page per file in the content collection, plus the /porady hub.
const GUIDE_PAGES = readdirSync(join(ROOT, "src", "content", "guides", "uk")).filter((f) => f.endsWith(".md")).map((f) => `/porady/${f.replace(/\.md$/, "")}.html`);

test("the build produced the 13 static pages + the /porady hub + one page per guide", () => {
  assert.ok(GUIDE_PAGES.length >= 9, `${GUIDE_PAGES.length} guide sources`);
  const expected = ["/404.html", "/delete-account.html", "/dlia-kliientiv.html", "/dlia-maistriv.html", "/index.html", "/l/booking.html", "/l/cancel-confirmed.html", "/l/cancel.html", "/l/invite.html", "/l/review.html", "/porady.html", "/privacy.html", "/support.html", "/terms.html", ...GUIDE_PAGES];
  assert.deepEqual(htmlFiles.map(name).sort(), expected.sort());
});

describe("the salon wizard fragment (phase 016)", () => {
  const frag = readFileSync(join(DIST, FRAGMENT), "utf8");
  test("exists, and its only script is the JSON data block (nothing executable, no handlers, no external sub-resources)", () => {
    const scripts = [...frag.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim());
    assert.deepEqual(scripts, ['type="application/json" id="book-i18n"']);
    assert.equal(/\s on[a-z]+\s*=\s*["']/i.test(frag.replace(/<style[\s\S]*?<\/style>/g, "")), false);
    assert.equal(/javascript:/i.test(frag), false);
    assert.equal(/\ssrc="(?:https?:)?\/\//.test(frag), false);
  });
  test("is not a page: no <html>, no <title>, no canonical", () => assert.equal(/<html|<title|rel="canonical"/.test(frag), false));
});

describe("CSP-safe markup (script-src 'self', no inline code)", () => {
  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    test(`${name(file)}: no inline script, no on*= handler, no javascript: URL, no external sub-resource`, () => {
      const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs, body]) => !/\bsrc=/.test(attrs) && !/type="application\/ld\+json"/.test(attrs) && body.trim());
      assert.deepEqual(inline.map((m) => m[2].slice(0, 60)), [], "inline <script> would be blocked by the CSP");
      assert.equal(/\s on[a-z]+\s*=\s*["']/i.test(html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "")), false, "inline event handler");
      assert.equal(/href\s*=\s*["']\s*javascript:/i.test(html), false);
      const external = [...html.matchAll(/<(?:script|img|iframe|source)\b[^>]*\ssrc="((?:https?:)?\/\/[^"]+)"/g)].map((m) => m[1]);
      const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]).filter((l) => /rel="(stylesheet|preload|icon|apple-touch-icon|modulepreload)"/.test(l)).filter((l) => /href="(https?:)?\/\//.test(l));
      assert.deepEqual([...external, ...links], [], "page loads something from another origin");
    });
  }
});

describe("analytics (phase 007): injected after load, never in the HTML", () => {
  const chunk = readdirSync(join(DIST, "_astro")).find((f) => f.startsWith("Analytics.astro_astro_type_script"));
  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    const token = name(file).startsWith("/l/");
    test(`${name(file)}: ${token ? "no analytics marker, loader or tag" : "marker + loader module, no render-path third-party tag"}`, () => {
      assert.equal(/umami|cloudflareinsights|data-website-id|data-cf-beacon/.test(html), false, "a third-party tag in the HTML would delay LCP");
      assert.equal(html.includes("beautica-analytics"), !token);
      assert.equal(html.includes(chunk), !token);
    });
  }
  test("the loader injects both tags with their attributes, after the load event / idle", () => {
    assert.ok(chunk, "Analytics loader chunk missing");
    const js = readFileSync(join(DIST, "_astro", chunk), "utf8") + readdirSync(join(DIST, "_astro")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(DIST, "_astro", f), "utf8")).join("\n");
    for (const v of [UMAMI_SCRIPT_SRC, UMAMI_HOST_URL, UMAMI_WEBSITE_ID, UMAMI_DOMAINS, CF_BEACON_SRC, CF_BEACON_TOKEN, "data-exclude-search", "data-exclude-hash", "data-cf-beacon", "requestIdleCallback", "load"]) assert.ok(js.includes(v), `${v} missing from the built loader`);
  });
  test("CSP allows exactly the analytics origins (script cloud.umami.is + beacon host; connect gateway + cloudflareinsights), token routes none", () => {
    const headers = readFileSync(join(DIST, "_headers"), "utf8");
    const star = headers.split(/\n(?=\S)/).find((b) => b.startsWith("/*")).match(/Content-Security-Policy: (.+)/)[1];
    assert.ok(star.includes(`script-src 'self' ${UMAMI_SCRIPT_SRC} ${CF_BEACON_SRC};`), star);
    assert.ok(star.includes(`${UMAMI_HOST_URL}/api/send https://cloudflareinsights.com/cdn-cgi/rum;`), star);
    for (const p of ["/l/*", "/invite/*", "/bookings/*", "/book/cancel/*"]) {
      const csp = headers.split(/\n(?=\S)/).find((b) => b.startsWith(p + "\n")).match(/^\s+Content-Security-Policy: (.+)$/m)?.[1];
      assert.ok(csp && !/umami|cloudflareinsights/.test(csp), `${p}: token CSP carries analytics origins`);
    }
    const tsSrc = readFileSync(join(ROOT, "src/lib/securityHeaders.ts"), "utf8");
    assert.ok(tsSrc.includes(UMAMI_SCRIPT_SRC) && tsSrc.includes(`${UMAMI_HOST_URL}/api/send`) && tsSrc.includes(CF_BEACON_SRC));
  });
});

describe("size budgets (README § 4: JS <= 5 KB gz static, CSS <= 25 KB gz, fonts <= 4 files / 110 KB)", () => {
  for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    test(`${name(file)}: inlined CSS <= 25 KB gz, JS <= 5 KB gz, critical fonts preloaded, <= 4 files / 110 KB`, () => {
      const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
      assert.ok(gz(Buffer.from(css)) <= 25 * KB, `inline CSS is ${gz(Buffer.from(css))} B gz`);
      const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]).filter((u) => u.startsWith("/")); // same-origin only
      const jsGz = scripts.reduce((n, src) => n + gz(readFileSync(join(DIST, src))), 0);
      assert.ok(jsGz <= 5 * KB, `JS is ${jsGz} B gz (${scripts.join(", ")})`);
      const fonts = [...html.matchAll(/<link[^>]*rel="preload"[^>]*as="font"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(fonts.length <= 4, `${fonts.length} preloaded font files`);
      const fontBytes = fonts.reduce((n, f) => n + statSync(join(DIST, f)).size, 0);
      assert.ok(fontBytes <= 110 * KB, `preloaded fonts are ${fontBytes} B`);
      // A lost preload makes the webfont arrive after first paint and reflow wrapped text (CLS 0.06 on / when the Nunito preload was dropped).
      // Token pages also preload Comfortaa Latin: a lazily fetched font would send the token URL as Referer.
      // The legal pages preload the small "latin basic" files instead of the full Latin faces (fonts-legal.css); the other pages preload the full ones.
      // Guide articles (/porady/*) use the LegalPage layout too; the /porady hub loads the basic faces as well (basicLatin).
      // The 3 image-LCP pages (Layout `deferLatin`, phase 076) preload Comfortaa basic Latin only: the Nunito Latin faces arrive after window load (no preload at all).
      const deferred = IMAGE_LCP_PAGES.some((p) => name(file) === `/${p}.html`);
      const legal = ["/privacy.html", "/terms.html", "/support.html", "/delete-account.html"].includes(name(file)) || name(file).startsWith("/porady/") || name(file) === "/porady.html";
      const required = ["nunito-cyrillic-wght", "comfortaa-cyrillic-wght", ...(deferred ? [] : [legal ? "nunito-latin-basic-wght" : "nunito-latin-wght"]), ...(name(file).startsWith("/l/") ? ["comfortaa-latin-wght"] : legal || deferred ? ["comfortaa-latin-basic-wght"] : [])];
      if (deferred) assert.ok(!fonts.some((f) => /nunito-latin/.test(f)), `${name(file)}: a deferred page must not preload a Nunito Latin face (${fonts.join(", ")})`);
      for (const r of required) assert.ok(fonts.some((f) => f.includes(r)), `${r} is no longer preloaded (${fonts.join(", ")})`);
    });
  }
});

describe("Nunito Latin deferral (phase 076, Layout `deferLatin`): only the 3 image-LCP pages load it after window load", () => {
  const html = (stem) => readFileSync(join(DIST, `${stem}.html`), "utf8");
  const preloads = (h) => [...h.matchAll(/<link[^>]*rel="preload"[^>]*as="font"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  /** a same-origin module script of the page whose bundle appends the fonts-deferred.css <link> (the page's own `<script>` entry: index / dlia-kliientiv / dlia-maistriv). A shared chunk that carries it fails this test on purpose: the defer must stay in the page entry, not in a chunk other pages load */
  const hasDeferScript = (h) => [...h.matchAll(/<script\b[^>]*\ssrc="(\/[^"]+)"/g)].some((m) => /fonts-deferred\.[\w-]+\.css/.test(readFileSync(join(DIST, m[1]), "utf8")));
  for (const stem of IMAGE_LCP_PAGES)
    test(`/${stem}: no Nunito Latin preload, Comfortaa Latin basic preload kept, font-defer script present, Nunito Latin not in the inlined CSS`, () => {
      const h = html(stem);
      const p = preloads(h);
      assert.ok(!p.some((f) => /nunito-latin/.test(f)), `Nunito Latin is preloaded: ${p}`);
      assert.ok(p.some((f) => /comfortaa-latin-basic-wght/.test(f)), `Comfortaa Latin basic preload lost (wordmark would flash): ${p}`);
      assert.ok(hasDeferScript(h), "font-defer script missing");
      const inline = [...h.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
      assert.ok(!/nunito-latin/.test(inline), "a static Nunito Latin face is still inlined");
    });
  for (const stem of ["privacy", "porady", "404"])
    test(`/${stem}: Nunito Latin stays static (inlined @font-face), no font-defer script`, () => {
      const h = html(stem);
      assert.ok(!hasDeferScript(h), "font-defer script on a non-deferred page");
      const inline = [...h.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
      assert.match(inline, /nunito-latin-wght-normal/, "full Nunito Latin face no longer static");
      assert.ok(preloads(h).some((f) => /nunito-latin/.test(f)), "Nunito Latin preload lost");
      assert.ok(preloads(h).some((f) => /comfortaa-latin/.test(f)), "Comfortaa Latin preload lost");
    });
  test("fonts-deferred.css is the full Nunito Latin face followed by the basic one (later rule wins)", () => {
    const css = readFileSync(join(ROOT, "src/styles/fonts-deferred.css"), "utf8");
    assert.deepEqual([...css.matchAll(/@import "\.\/([^"]+)"/g)].map((m) => m[1]), ["fonts-latin.css", "fonts-legal-nunito.css"]);
  });
});

describe("security headers: public/_headers (static assets) == src/lib/securityHeaders.ts (Worker)", () => {
  const ts = readFileSync(join(ROOT, "src/lib/securityHeaders.ts"), "utf8");
  const headers = readFileSync(join(DIST, "_headers"), "utf8");
  const star = headers.split(/\n(?=\S)/).find((b) => b.startsWith("/*"));
  const fromHeaders = (h) => star.match(new RegExp(`^\\s+${h}: (.+)$`, "m"))?.[1];

  test("Content-Security-Policy is identical", () => {
    const body = ts.match(/export const CSP = \[([\s\S]*?)\]\.join/)[1];
    const csp = body.split("\n").map((l) => l.trim().match(/^"([^"]+)"/)?.[1]).filter(Boolean).join("; "); // first string per line: trailing comments may quote too
    assert.equal(fromHeaders("Content-Security-Policy"), csp);
  });

  for (const h of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]) {
    test(`${h} is identical`, () => {
      const v = ts.match(new RegExp(`"${h}": "([^"]+)"`))?.[1];
      assert.ok(v, `${h} missing in securityHeaders.ts`);
      assert.equal(fromHeaders(h), v);
    });
  }

  test("every token prefix is covered by a no-referrer / no-store / noindex rule that drops the default Referrer-Policy", () => {
    for (const p of ["/l/*", "/invite/*", "/bookings/*", "/book/cancel/*"]) {
      const block = headers.split(/\n(?=\S)/).find((b) => b.startsWith(p + "\n"));
      assert.ok(block, `no rule for ${p}`);
      assert.match(block, /^\s+! Referrer-Policy$/m, `${p} must detach the inherited Referrer-Policy`);
      assert.match(block, /^\s+Referrer-Policy: no-referrer$/m);
      assert.match(block, /^\s+Cache-Control: no-store$/m);
      assert.match(block, /^\s+X-Robots-Tag: noindex, nofollow$/m);
    }
  });

  test("the rewrites cover the four e-mail link shapes", () => {
    const r = readFileSync(join(DIST, "_redirects"), "utf8");
    for (const line of ["/invite/accept /l/invite 200", "/bookings/:id/review /l/review 200", "/bookings/:id /l/booking 200", "/book/cancel/:token /l/cancel 200"]) assert.ok(r.split("\n").includes(line), line);
  });
});

test("the legal pages load the small Latin basic subset, not the full Latin face (font budget headroom)", async () => {
  const { BASIC_RANGE } = await import("../scripts/subset-fonts.mjs");
  const legal = readFileSync(join(ROOT, "src", "styles", "fonts-legal.css"), "utf8");
  assert.deepEqual([...legal.matchAll(/@import "\.\/([^"]+)"/g)].map((m) => m[1]), ["fonts-legal-nunito.css", "fonts-legal-comfortaa.css"], "fonts-legal.css must import both halves of the basic faces");
  const css = ["fonts-legal-nunito.css", "fonts-legal-comfortaa.css"].map((f) => readFileSync(join(ROOT, "src", "styles", f), "utf8")).join("\n");
  assert.equal([...css.matchAll(/unicode-range: ([^;]+);/g)].map((m) => m[1]).join("|"), `${BASIC_RANGE}|${BASIC_RANGE}`, "fonts-legal-{nunito,comfortaa}.css ranges must equal BASIC_RANGE of scripts/subset-fonts.mjs");
  for (const p of ["privacy", "terms", "support", "delete-account"]) {
    const html = readFileSync(join(DIST, `${p}.html`), "utf8");
    const preloads = [...html.matchAll(/<link rel="preload" as="font"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(preloads.some((h) => /nunito-latin-basic-/.test(h)) && preloads.some((h) => /comfortaa-latin-basic-/.test(h)), `/${p} preloads the basic subsets: ${preloads}`);
    assert.ok(!preloads.some((h) => /(nunito|comfortaa)-latin-wght-/.test(h)), `/${p} must not preload the full Latin faces`);
    // every Latin-range character of the visible text must be inside the basic range (otherwise the full face is requested on top)
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<head>[\s\S]*?<\/head>/, "").replace(/<[^>]+>/g, " ");
    const ok = (c) => c <= 0xa0 || c === 0xa9 || c === 0xab || c === 0xb7 || c === 0xbb;
    const outside = [...new Set([...text].filter((ch) => { const c = ch.codePointAt(0); return c < 0x100 && !ok(c); }))];
    assert.deepEqual(outside, [], `/${p} renders Latin characters outside the basic subset: ${outside}`);
  }
});

describe("token shells carry <meta name=\"referrer\" content=\"no-referrer\"> (phase 024: no sub-resource may leak the token URL as Referer)", () => {
  for (const shell of ["/l/cancel.html", "/l/invite.html", "/l/booking.html", "/l/review.html"])
    test(`${shell}: exactly one no-referrer meta in the built HTML`, () => {
      const html = readFileSync(join(DIST, shell), "utf8");
      const metas = [...html.matchAll(/<meta\b[^>]*\bname="referrer"[^>]*>/g)].map((m) => m[0]);
      assert.equal(metas.length, 1, `${shell}: ${metas.length} referrer metas`);
      assert.match(metas[0], /\bcontent="no-referrer"/);
    });
});

describe("guide articles and the /porady hub in the built HTML (phase 064)", () => {
  const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const front = (slug) => {
    const src = readFileSync(join(ROOT, "src", "content", "guides", "uk", `${slug}.md`), "utf8");
    const get = (k) => new RegExp(`^${k}:\\s*"?(.*?)"?\\s*$`, "m").exec(src)[1];
    return { title: get("title"), published: get("published"), updated: get("updated") };
  };
  const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

  for (const page of GUIDE_PAGES) {
    const slug = page.replace(/^\/porady\//, "").replace(/\.html$/, "");
    const html = readFileSync(join(DIST, page), "utf8");
    const fm = front(slug);
    test(`${page}: one H1 (= title), a TOC, the CTA band with the Google Play link and «Скоро в App Store»`, () => {
      const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")));
      assert.deepEqual(h1, [fm.title]);
      assert.match(html, /<nav aria-label="Зміст"[^>]*><ol class="toc"/, "no TOC");
      assert.ok((html.match(/<ol class="toc"[\s\S]*?<\/ol>/)[0].match(/<li\b/g) ?? []).length >= 2, "TOC has < 2 entries");
      const band = /<section class="cta-band"[^>]*aria-labelledby="h-cta"[\s\S]*?<\/section>/.exec(html)?.[0];
      assert.ok(band, "no CTA band");
      assert.match(band, /<a class="cta vt-cta" href="https:\/\/play\.google\.com\/store\/apps\/details\?id=com\.beautica\.app"[^>]*data-event="store_click"[^>]*data-placement="guide"/, "no Google Play .vt-cta button in the CTA band");
      assert.doesNotMatch(band, /<ul class="chips"|vt-pill/, "chip markup in the CTA band");
      assert.match(band, /<span class="soon"[^>]*>[\s\S]*?Скоро в App Store<\/span>/, "no «Скоро в App Store» label in the CTA band");
    });
    test(`${page}: JSON-LD Article (headline = title, dates = frontmatter, author Organization) + BreadcrumbList with 3 items`, () => {
      const blocks = ld(html);
      const article = blocks.find((b) => b["@type"] === "Article");
      assert.ok(article, "no Article");
      assert.equal(article.headline, fm.title);
      assert.equal(article.datePublished, fm.published);
      assert.equal(article.dateModified, fm.updated);
      assert.equal(article.author["@type"], "Organization");
      assert.equal(article.mainEntityOfPage, `https://beautica.app/porady/${slug}`);
      const crumbs = blocks.find((b) => b["@type"] === "BreadcrumbList");
      assert.ok(crumbs, "no BreadcrumbList");
      assert.deepEqual(crumbs.itemListElement.map((i) => [i.position, i.item]), [[1, "https://beautica.app/"], [2, "https://beautica.app/porady"], [3, `https://beautica.app/porady/${slug}`]]);
      assert.equal(crumbs.itemListElement[2].name, fm.title);
    });
    test(`${page}: self canonical, indexable`, () => {
      assert.ok(html.includes(`<link rel="canonical" href="https://beautica.app/porady/${slug}"`));
      assert.equal(/<meta name="robots" content="[^"]*noindex/.test(html), false);
    });
  }

  test("/porady hub: one H1, links to all guides, BreadcrumbList with 2 items", () => {
    const html = readFileSync(join(DIST, "porady.html"), "utf8");
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    const hrefs = new Set([...html.matchAll(/<a\b[^>]*\shref="(\/porady\/[^"#]+)"/g)].map((m) => m[1]));
    assert.deepEqual([...hrefs].sort(), GUIDE_PAGES.map((p) => p.replace(/\.html$/, "")).sort());
    const crumbs = ld(html).find((b) => b["@type"] === "BreadcrumbList");
    assert.deepEqual(crumbs.itemListElement.map((i) => [i.position, i.item]), [[1, "https://beautica.app/"], [2, "https://beautica.app/porady"]]);
    assert.ok(html.includes('<link rel="canonical" href="https://beautica.app/porady"'));
  });
});

describe("store_click wiring: CtaBand has no script of its own, so every page that renders it wires initClickEvents() in a page entry", () => {
  // track.ts `initClickEvents` = one delegated click listener on `[data-event]`; the string survives minification and is found through the module graph.
  const graph = (h) => {
    const seen = new Set();
    const walk = (p) => {
      if (seen.has(p)) return;
      seen.add(p);
      for (const m of readFileSync(join(DIST, p), "utf8").matchAll(/(?:from|import)\s*["'](\.\/[^"']+\.js)["']/g)) walk(`/_astro/${m[1].slice(2)}`);
    };
    for (const m of h.matchAll(/<script\b[^>]*\ssrc="(\/[^"]+\.js)"/g)) walk(m[1]);
    return [...seen];
  };
  const wired = (h) => graph(h).some((f) => readFileSync(join(DIST, f), "utf8").includes("[data-event]"));
  const bandPages = htmlFiles.filter((f) => readFileSync(f, "utf8").includes('class="cta-band')).map(name);
  test("the guide pages and / /dlia-kliientiv /dlia-maistriv /porady are found as CtaBand pages", () => {
    for (const p of [...GUIDE_PAGES, "/index.html", "/dlia-kliientiv.html", "/dlia-maistriv.html", "/porady.html"]) assert.ok(bandPages.includes(p), `${p} renders no CtaBand?`);
  });
  for (const p of GUIDE_PAGES) test(`${p}: loads a module script wiring initClickEvents`, () => assert.ok(wired(readFileSync(join(DIST, p), "utf8")), `${p}: no initClickEvents wiring`));
  test("every page that renders CtaBand wires initClickEvents", () => {
    const bad = bandPages.filter((p) => !wired(readFileSync(join(DIST, p), "utf8")));
    assert.deepEqual(bad, []);
  });
});
