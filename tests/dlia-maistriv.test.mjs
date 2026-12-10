// Phase 059 (+ 056 home redesign, 072 design D) QA: /dlia-maistriv structured data, copy from uk.json (features, FAQ, shot3, hero caption, band), links to it,
// the poster gallery, 14 px text floor, no horizontal scroll at 320, shot track = keyboard stop, sitemap lastmod. HTTP checks read the served HTML; layout checks run Chromium on localhost.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, open } from "./helpers/browser.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BASE, ROOT, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const SITE = "https://beautica.app";
const B2B = "/dlia-maistriv";
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
const norm = (s) => decode(s).replace(/\s+/g, " ").trim(); // \s also folds U+00A0, so uk.json non-breaking spaces compare equal to the served text
const text = (html) => norm(html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " "));
const mainOf = (html) => html.match(/<main[\s\S]*?<\/main>/)[0];
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [].concat(JSON.parse(m[1])));

describe("/dlia-maistriv structured data and copy", () => {
  test("JSON-LD: BreadcrumbList is Головна (1, /) then Для майстрів і салонів (2, /dlia-maistriv)", async () => {
    const { body } = await rawRequest(B2B);
    const crumbs = jsonLd(body).find((n) => n["@type"] === "BreadcrumbList");
    assert.ok(crumbs, "no BreadcrumbList");
    assert.deepEqual(
      crumbs.itemListElement.map((i) => [i.position, i.name, i.item ?? i["@id"]]),
      [
        [1, uk.b2b.crumbHome, `${SITE}/`],
        [2, uk.b2b.crumbHere, `${SITE}${B2B}`],
      ],
    );
  });

  test("JSON-LD: WebPage names this URL in Ukrainian; no FAQPage type anywhere", async () => {
    const { body } = await rawRequest(B2B);
    const nodes = jsonLd(body);
    const page = nodes.find((n) => n["@type"] === "WebPage");
    assert.ok(page, "no WebPage");
    assert.equal(page.url, `${SITE}${B2B}`);
    assert.equal(page.name, uk.b2b.h1);
    assert.equal(page.inLanguage, "uk");
    assert.equal(JSON.stringify(nodes).includes("FAQPage"), false, "FAQPage is not allowed (README SEO checklist)");
  });

  test("no visible breadcrumb nav (the header tabs show the place); the JSON-LD BreadcrumbList stays", async () => {
    const { body } = await rawRequest(B2B);
    assert.doesNotMatch(mainOf(body), /<nav\b/, "a <nav> (breadcrumbs) is rendered inside <main>");
    assert.equal(body.includes(`aria-label="${uk.guides.crumbsLabel}"`), false, "a breadcrumb nav is rendered");
    assert.ok(jsonLd(body).some((n) => n["@type"] === "BreadcrumbList"), "BreadcrumbList JSON-LD lost");
  });

  test("features: the six cards carry the h3 titles b2b.f1t..f6t and their texts, in order", async () => {
    const { body } = await rawRequest(B2B);
    const sec = body.match(/<section[^>]*aria-labelledby="h-feat"[\s\S]*?<\/section>/)[0];
    const titles = [...sec.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => text(m[1]));
    assert.deepEqual(titles, [1, 2, 3, 4, 5, 6].map((n) => norm(uk.b2b[`f${n}t`])));
    const texts = [...sec.matchAll(/<p class="vt-prose"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]));
    assert.deepEqual(texts, [1, 2, 3, 4, 5, 6].map((n) => norm(uk.b2b[`f${n}`])));
  });

  test("FAQ: exactly 3 items (q1, q2, q5) with the question and answer text of uk.json", async () => {
    const { body } = await rawRequest(B2B);
    const items = [...body.slice(body.indexOf("<main")).matchAll(/<details[\s\S]*?<\/details>/g)].map((m) => ({ q: text(m[0].match(/<summary[\s\S]*?<\/summary>/)[0]), a: text(m[0].match(/<\/summary>([\s\S]*)<\/details>/)[1]) }));
    assert.deepEqual(items, [1, 2, 5].map((n) => ({ q: norm(uk.b2b[`q${n}`]), a: norm(uk.b2b[`a${n}`]) })));
    for (const n of [3, 4]) assert.equal(`q${n}` in uk.b2b, false, `uk.b2b.q${n} should be deleted`);
  });

  test("FAQ: the iOS answer says «лютому–березні 2027» and does not promise a live iOS app", async () => {
    const { body } = await rawRequest(B2B);
    const faq = [...body.matchAll(/<details[\s\S]*?<\/details>/g)].map((m) => text(m[0]));
    assert.ok(faq.some((f) => f.includes("лютому–березні 2027")), "iOS FAQ answer lost its date");
    assert.equal(uk.b2b.a5.includes("лютому–березні 2027"), true);
    assert.equal(/App Store.*(доступн|завантаж)/i.test(faq.join(" ")) && !/очікуємо/.test(faq.join(" ")), false);
  });

  test("gallery shot3 says «фото робіт» and not «контакти» (the profile shows no contacts)", async () => {
    assert.ok(uk.b2b.shot3.includes("фото робіт"));
    assert.equal(/контакт/i.test(uk.b2b.shot3), false);
    const { body } = await rawRequest(B2B);
    const captions = [...body.matchAll(/<li class="shot"[\s\S]*?<p class="vt-prose"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]));
    assert.deepEqual(captions, [1, 2, 3].map((n) => norm(uk.b2b[`shot${n}`])));
    assert.ok(captions[2].includes("фото робіт"));
    assert.equal(/контакт/i.test(captions[2]), false);
  });

  test("hero figcaption is b2b.heroCaption; the hero image alt is b2b.heroAlt", async () => {
    const { body } = await rawRequest(B2B);
    const hero = body.match(/<section class="hero"[\s\S]*?<\/section>/)[0];
    assert.equal(text(hero.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/)[1]), norm(uk.b2b.heroCaption));
    assert.equal(decode(hero.match(/<img\b[^>]*\balt="([^"]*)"/)[1]), uk.b2b.heroAlt);
  });

  test("closing band: placement b2b_band on its store link, copy b2b.bandText, no other band", async () => {
    const { body } = await rawRequest(B2B);
    const bands = body.match(/<section class="cta-band deep"[\s\S]*?<\/section>/g) ?? [];
    assert.equal(bands.length, 1);
    assert.match(bands[0], /data-placement="b2b_band"/);
    assert.ok(text(bands[0]).includes(norm(uk.b2b.bandText)));
    assert.match(body.match(/<section class="hero"[\s\S]*?<\/section>/)[0], /data-placement="b2b_hero"/);
  });

  test("exactly one eager image in <main> (the hero poster, fetchpriority=high); every other image is lazy", async () => {
    const { body } = await rawRequest(B2B);
    const imgs = mainOf(body).match(/<img\b[^>]*>/g);
    const eager = imgs.filter((t) => /loading="eager"/.test(t));
    assert.equal(eager.length, 1, `${eager.length} eager images in <main>`);
    assert.match(eager[0], /fetchpriority="high"/);
    assert.equal(imgs.indexOf(eager[0]), 0, "the eager image is not the hero (first image)");
    assert.equal(imgs.filter((t) => /fetchpriority="high"/.test(t)).length, 1);
    for (const t of imgs.slice(1)) assert.match(t, /loading="lazy"/, t);
  });

  test("sitemap-0.xml lists /dlia-maistriv once with lastmod = B2B_LASTMOD (src/lib/seoDates.ts), not in the future", async () => {
    const want = /B2B_LASTMOD\s*=\s*"(\d{4}-\d{2}-\d{2})"/.exec(readFileSync(join(ROOT, "src/lib/seoDates.ts"), "utf8"))?.[1];
    assert.ok(want, "B2B_LASTMOD not found in seoDates.ts");
    const xml = (await rawRequest("/sitemap-0.xml")).body;
    const entries = [...xml.matchAll(/<url><loc>([^<]*)<\/loc><lastmod>([^<]*)<\/lastmod><\/url>/g)].filter((m) => m[1] === `${SITE}${B2B}`);
    assert.equal(entries.length, 1, "sitemap entry count");
    assert.equal(entries[0][2].slice(0, 10), want);
    assert.ok(want <= new Date().toISOString().slice(0, 10), `lastmod ${want} is in the future`);
  });

  test("no Russian-only letters (ы э ъ ё) in the visible text of / and /dlia-maistriv", async () => {
    for (const path of ["/", B2B]) {
      const t = text((await rawRequest(path)).body);
      assert.deepEqual(t.match(/[ыэъё]/gi) ?? [], [], `${path} has Russian-looking letters`);
    }
  });

  test("og:image is the page's own file, served 200 as image/png, for / and /dlia-maistriv", async () => {
    for (const [path, img] of [["/", "/og/home.png"], [B2B, "/og/dlia-maistriv.png"]]) {
      const { body } = await rawRequest(path);
      assert.equal(body.match(/<meta property="og:image" content="([^"]*)"/)?.[1], SITE + img);
      assert.equal(body.match(/<meta name="twitter:image" content="([^"]*)"/)?.[1], SITE + img);
      const file = await rawRequest(img);
      assert.equal(file.status, 200);
      assert.match(file.headers["content-type"], /^image\/png/);
    }
  });
});

describe("links to /dlia-maistriv", () => {
  const PAGES = ["/", B2B, "/privacy", "/terms", "/support", "/delete-account", "/not-a-real-page"];
  for (const path of PAGES) {
    test(`${path}: the footer links to /dlia-maistriv with «${uk.footer.forMasters}»`, async () => {
      const { body } = await rawRequest(path);
      const footer = body.match(/<footer[\s\S]*?<\/footer>/)?.[0];
      assert.ok(footer, "no <footer>");
      const link = footer.match(/<a[^>]*href="\/dlia-maistriv"[^>]*>([\s\S]*?)<\/a>/);
      assert.ok(link, "footer lacks the link");
      assert.equal(text(link[1]), uk.footer.forMasters);
    });
  }

  test("/: the masters card inside <main> links to /dlia-maistriv", async () => {
    const { body } = await rawRequest("/");
    const main = body.match(/<main[\s\S]*?<\/main>/)[0];
    assert.match(main, /<a[^>]*href="\/dlia-maistriv"/);
  });

  test("the header of /dlia-maistriv marks «Для майстрів» as the current page", async () => {
    const { body } = await rawRequest(B2B);
    const header = body.match(/<header[\s\S]*?<\/header>/)[0];
    assert.match(header, /href="\/dlia-maistriv"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/dlia-maistriv"/);
  });
});

describe("shot track tabindex (the track swipes below 1024 px, so it is a keyboard stop at every width)", () => {
  test("tabindex=0 at 360 and at 1280", async () => {
    for (const width of [360, 1280]) {
      const { context, page } = await open(browser, { width });
      try {
        await page.goto(BASE + B2B);
        const track = page.getByRole("group", { name: uk.b2b.shotsLabel });
        await track.waitFor({ state: "attached" });
        assert.equal(await track.getAttribute("tabindex"), "0", `@${width}`);
      } finally {
        await context.close();
      }
    }
  });
});

describe("phone layout", () => {
  for (const width of [320, 360]) {
    for (const path of ["/", B2B]) {
      test(`${path} @${width}: no horizontal scroll`, async () => {
        const { context, page, problems } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
          assert.ok(m.sw <= m.cw, `scrollWidth ${m.sw} > clientWidth ${m.cw}`);
          assert.deepEqual(problems, []);
        } finally {
          await context.close();
        }
      });

      test(`${path} @${width}: ${path === "/" ? "the two handshake phones: one column, one left edge, inside the viewport" : "the gallery track scrolls inside itself (3 posters, none wider than 72 vw)"}`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          if (path === "/") {
            const rows = await page.locator(".hs .shot-frame").evaluateAll((els) =>
              els.map((f) => {
                const r = f.getBoundingClientRect();
                return { left: Math.round(r.left), top: r.top, right: r.right, w: r.width };
              }),
            );
            // W076 handshake A: below 768 the phones are not displayed (one card, two IconWell rows, their lazy images are never fetched).
            assert.equal(rows.length, 2, "the handshake holds a client phone and a master phone");
            for (const r of rows) assert.equal(r.w, 0, `a handshake phone is displayed below 768 (${r.w}px)`);
            const wells = await page.locator(".hs .icon-well").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
            assert.deepEqual(wells, [48, 48], "two IconWells are visible below 768");
          } else {
            // content-visibility:auto skips layout (scrollWidth == clientWidth) until the track nears the viewport: bring it in first.
            await page.locator(".shots-track").scrollIntoViewIfNeeded();
            await page.waitForFunction(() => { const t = document.querySelector(".shots-track"); return t.scrollWidth > t.clientWidth; });
            const m = await page.evaluate(() => {
              const t = document.querySelector(".shots-track");
              const d = document.documentElement;
              return { sw: t.scrollWidth, cw: t.clientWidth, overflowX: getComputedStyle(t).overflowX, page: [d.scrollWidth, d.clientWidth], cards: [...t.querySelectorAll(".shot-frame.poster")].map((c) => c.getBoundingClientRect().width) };
            });
            assert.equal(m.overflowX, "auto");
            assert.ok(m.sw > m.cw, "the track does not scroll");
            assert.ok(m.page[0] <= m.page[1], `the page scrolls sideways (${m.page})`);
            assert.equal(m.cards.length, 3);
            for (const w of m.cards) assert.ok(w > 0 && w <= width * 0.72 + 0.5, `poster ${w}px wide`);
          }
        } finally {
          await context.close();
        }
      });
    }
  }
});

describe("poster gallery", () => {
  test("the 3 gallery posters carry fetchpriority=low and are lazy; the track is a keyboard stop of 3 items", async () => {
    const { body } = await rawRequest(B2B);
    const track = body.match(/<div class="swipe-track shots-track"[\s\S]*?<\/ul>/)[0];
    const imgs = track.match(/<img\b[^>]*>/g);
    assert.equal(imgs.length, 3);
    for (const t of imgs) {
      assert.match(t, /fetchpriority="low"/, t);
      assert.match(t, /loading="lazy"/, t);
    }
  });

  test("@360: gallery posters are not fetched before the track is scrolled into view, and load once it is", async () => {
    const { context, page } = await open(browser, { width: 360, height: 700 });
    try {
      await page.goto(BASE + B2B, { waitUntil: "load" });
      const gallery = page.locator(".shots-track img");
      assert.equal(await gallery.count(), 3);
      const loaded = () => gallery.evaluateAll((els) => els.filter((i) => i.complete && i.naturalWidth > 0).length);
      assert.equal(await loaded(), 0, "gallery images loaded before they were near the viewport");
      await page.locator(".shots-track").scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.querySelectorAll(".shots-track img")].every((i) => i.complete && i.naturalWidth > 0));
      assert.equal(await loaded(), 3);
    } finally {
      await context.close();
    }
  });

  test("@1280: the 3 posters sit side by side in a grid (no inner scroll), none cut off", async () => {
    const { context, page } = await open(browser, { width: 1280 });
    try {
      await page.goto(BASE + B2B, { waitUntil: "load" });
      const r = await page.evaluate(() => {
        const t = document.querySelector(".shots-track");
        return { sw: t.scrollWidth, cw: t.clientWidth, cards: [...t.querySelectorAll(".shot-frame.poster")].map((c) => { const b = c.getBoundingClientRect(); return { l: b.left, r: b.right, top: Math.round(b.top), w: b.width }; }) };
      });
      assert.ok(r.sw <= r.cw + 1, "the track scrolls at 1280");
      assert.equal(r.cards.length, 3);
      assert.equal(new Set(r.cards.map((c) => c.top)).size, 1, "posters are not in one row");
      for (const c of r.cards) assert.ok(c.w > 0 && c.l >= 0 && c.r <= 1280);
    } finally {
      await context.close();
    }
  });
});

// WEB-91 (docs/specs/website.md § 3): size floor tiers: body text >= 14 px; .site-header and .vt-cta >= 12 px; .vt-label / .vt-pill >= 11 px
// and at most 32 chars; aria-hidden subtrees are exempt but must hold nothing focusable.
const WEB91_PATHS = ["/", "/dlia-kliientiv", B2B, "/porady"];
// Phase 072 added B2B (its hero is a `DownloadGroup cta`, phase-072 § Sections row 1); phase 074 adds /porady and the guides.
const GUIDE = "/porady/yak-obraty-maistra-manikiuru";
const WEB91_STORE_PATHS = ["/", "/dlia-kliientiv", B2B, "/porady", GUIDE];
describe("WEB-91 text size floor", () => {
  for (const width of [320, 360]) {
    for (const path of WEB91_PATHS) {
      test(`${path} @${width}: WEB-91 every visible, non-aria-hidden text element is >= 14 px (header and .vt-cta >= 12 px)`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const small = await page.evaluate(() => {
            const out = new Set();
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (!n.nodeValue.trim()) continue;
              const el = n.parentElement;
              if (el.closest("script, style, noscript")) continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue; // closed <details>, sr-only
              if (el.closest('[aria-hidden="true"]')) continue; // WEB-91: decorative, hidden from assistive tech
              const fs = parseFloat(getComputedStyle(el).fontSize);
              const floor = el.closest(".vt-label, .vt-pill") ? 11 : el.closest(".site-header, .vt-cta") ? 12 : 14; // the menu group overlines are .vt-label (11 px) inside the header (W076)
              const text = n.nodeValue.trim();
              const tag = `${el.tagName.toLowerCase()}.${el.className} ${fs}px «${text.slice(0, 30)}»`;
              if (fs < floor) out.add(tag);
              else if (floor === 11 && text.length > 32) out.add(`${tag} label >32ch`);
            }
            return [...out];
          });
          assert.deepEqual(small, []);
        } finally {
          await context.close();
        }
      });
    }
  }

  for (const width of [320, 360]) {
    for (const path of WEB91_STORE_PATHS) {
      test(`${path} @${width}: WEB-91 store links outside the header are .vt-cta (not .vt-pill) and >= 12 px`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const links = await page.evaluate(() =>
            [...document.querySelectorAll('a[data-event="store_click"]')]
              .filter((a) => !a.closest(".site-header"))
              .map((a) => ({ id: `${a.tagName.toLowerCase()}.${a.className}`, placement: a.dataset.placement, cta: a.matches(".vt-cta"), pill: a.matches(".vt-pill"), fs: parseFloat(getComputedStyle(a).fontSize) })),
          );
          assert.ok(links.length > 0, "no store_click link outside the header");
          assert.deepEqual(links.filter((l) => !l.cta || l.pill || l.fs < 12), []);
          if (path.startsWith("/porady")) assert.deepEqual(links.filter((l) => l.placement !== "guide"), [], "guide band keeps placement=guide");
        } finally {
          await context.close();
        }
      });
    }
  }

  for (const path of WEB91_PATHS) {
    test(`${path}: WEB-91 no focusable element inside [aria-hidden="true"]`, async () => {
      const { context, page } = await open(browser, { width: 360 });
      try {
        await page.goto(BASE + path, { waitUntil: "load" });
        const bad = await page.evaluate(() =>
          [...document.querySelectorAll('[aria-hidden="true"] :is(a, button, input, select, textarea, [tabindex])')].map((e) => `${e.tagName.toLowerCase()}.${e.className}`),
        );
        assert.deepEqual(bad, []);
      } finally {
        await context.close();
      }
    });
  }
});
