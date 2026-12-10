// Phase 077 (WEB-85/86, W077) phone header in Chromium on localhost: no burger below 768 px, the same 4-tab track on its own pinned row (12 / 13 / 14 px),
// the track scrolling inside itself at 320 px with the current tab in view, no help links in the header (footer only), 768 px and up unchanged.
// Plus the W076 phone layer that stays: footer B, handshake A, page overflow, swipe tracks, viewport-fit, Nunito Latin. Copy comes from uk.json. Waits are on conditions only.
// The static markup of tabs / footer lists (HTTP) is in tests/ia-chrome.test.mjs; the header row layout is in tests/header-showcase.test.mjs.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, ROOT, requireBase, uk } from "./helpers/env.mjs";

requireBase();
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const GUIDE = "/porady/yak-zapysatysia-do-maistra-onlain";
const INFO_ROUTES = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", GUIDE, "/privacy"];
const FOOTER_ROUTES = [...INFO_ROUTES, "/terms", "/support", "/delete-account"];
const TABS = [
  { href: "/", label: uk.nav.home },
  { href: "/dlia-kliientiv", label: uk.nav.clients },
  { href: "/dlia-maistriv", label: uk.nav.masters },
  { href: "/porady", label: uk.guides.navGuides },
];

async function withPage(opts, fn) {
  const { context, page, problems } = await open(browser, opts);
  try {
    await fn(page);
    assert.deepEqual(problems, [], "console/page errors");
  } finally {
    await context.close();
  }
}

const links = (page) => page.locator("header.site-header .aud .seg-link");
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
/** The bundled module centres the current tab once on load: wait for the condition (tab fully inside the track), never a fixed sleep. */
const currentInView = (page) =>
  page.waitForFunction(() => {
    const seg = document.querySelector("header.site-header .seg");
    const a = seg?.querySelector('[aria-current="page"]');
    if (!a) return false;
    const s = seg.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return r.left >= s.left - 0.5 && r.right <= s.right + 0.5;
  });

describe("no burger below 768 px: the tab track is the header's row 2 (WEB-85, W077)", () => {
  for (const width of [320, 360, 400, 767]) {
    test(`@${width} /: no details / summary / .burger / #menu-sheet; row 2 is visible with the 4 tabs in order`, async () => {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await links(page).first().waitFor({ state: "visible" });
        assert.equal(await page.locator("header.site-header details, header.site-header summary, .burger, #menu-sheet, details.menu").count(), 0, "burger/menu markup present");
        assert.equal(await page.locator("header.site-header .aud").isVisible(), true, ".aud hidden");
        const hrefs = await links(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")));
        assert.deepEqual(hrefs, TABS.map((x) => x.href));
        const texts = await links(page).evaluateAll((as) => as.map((a) => a.innerText.replace(/ /g, " ").trim()));
        TABS.forEach((x, i) => assert.ok(texts[i].startsWith(x.label), `tab ${i}: «${texts[i]}»`));
        // row 1 (logo + store) sits above row 2 (tabs)
        const brand = await page.locator("header.site-header .brand").first().boundingBox();
        const aud = await page.locator("header.site-header .aud").boundingBox();
        assert.ok(aud.y >= brand.y + brand.height - 1, `tabs are not on their own row: ${JSON.stringify({ brand, aud })}`);
      });
    });
  }

  test("@360 /: «Майстрам і салонам» only from 600 px", async () => {
    for (const [width, more] of [[599, false], [600, true]]) {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        assert.equal(await page.locator(".seg-more").first().isVisible(), more, `@${width}`);
      });
    }
  });
});

describe("tab type size and tap boxes (W077)", () => {
  const SIZES = [[320, "12px"], [360, "12px"], [399, "12px"], [400, "13px"], [767, "13px"], [768, "14px"], [1280, "14px"]];
  for (const [width, px] of SIZES)
    test(`@${width}: tab text is ${px}`, async () => {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        const sizes = await links(page).evaluateAll((as) => as.map((a) => getComputedStyle(a).fontSize));
        assert.deepEqual(sizes, [px, px, px, px]);
      });
    });

  for (const width of [320, 360, 767])
    test(`@${width}: every tab box is >= 48x48 and the visible pill (::before) is 40 px tall`, async () => {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        const boxes = await links(page).evaluateAll((as) => as.map((a) => { const r = a.getBoundingClientRect(); return { w: r.width, h: r.height, pill: getComputedStyle(a, "::before").height }; }));
        for (const b of boxes) {
          assert.ok(Math.round(b.w) >= 48 && Math.round(b.h) >= 48, `tab box ${b.w}x${b.h}`);
          assert.equal(b.pill, "40px", "pill height");
        }
      });
    });

  test("@768 and @1280: the pill pseudo-element is off (the 768 px header is unchanged: current tab paints on the link)", async () => {
    for (const width of [768, 1280]) {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        const r = await page.locator('header.site-header .seg-link[aria-current="page"]').evaluate((a) => ({ content: getComputedStyle(a, "::before").content, bg: getComputedStyle(a).backgroundImage }));
        assert.equal(r.content, "none", `@${width}`);
        assert.match(r.bg, /gradient/, `@${width}: current tab has no gradient on the link`);
      });
    }
  });
});

describe("the track scrolls inside itself, never the page (W077)", () => {
  for (const path of ["/porady", GUIDE])
    test(`@320 ${path}: the track overflows, the current «${uk.guides.navGuides}» tab ends up fully inside it, hidden scrollbar + snap, page does not scroll sideways`, async () => {
      await withPage({ width: 320 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await currentInView(page);
        const seg = await page.locator("header.site-header .seg").evaluate((s) => ({ sw: s.scrollWidth, cw: s.clientWidth, left: s.scrollLeft, snap: getComputedStyle(s).scrollSnapType, bar: getComputedStyle(s).scrollbarWidth }));
        assert.ok(seg.sw > seg.cw, `the track does not overflow at 320 (${seg.sw} <= ${seg.cw})`);
        assert.ok(seg.left > 0, "the current tab was not scrolled into view");
        assert.match(seg.snap, /^x( proximity)?$/, "snap must be x proximity (serialised «x»), not mandatory");
        assert.equal(seg.bar, "none");
        assert.equal(await page.locator('header.site-header [aria-current="page"]').innerText(), uk.guides.navGuides);
        assert.ok(await noSideScroll(page), "page scrolls sideways");
      });
    });

  for (const width of [360, 414])
    test(`@${width} /porady: the track does not overflow`, async () => {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/porady", { waitUntil: "domcontentloaded" });
        await links(page).first().waitFor({ state: "visible" });
        assert.equal(await page.locator("header.site-header .seg").evaluate((s) => s.scrollWidth > s.clientWidth), false);
        assert.ok(await noSideScroll(page));
      });
    });

  test("@320 without JS: the page does not scroll sideways, scrolling the track to its end reveals «Поради», every tab has an href", async () => {
    await withPage({ width: 320, javaScriptEnabled: false }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      assert.ok(await noSideScroll(page), "page scrolls sideways");
      assert.deepEqual(await links(page).evaluateAll((as) => as.map((a) => a.getAttribute("href"))), TABS.map((x) => x.href));
      const last = links(page).last();
      await page.locator("header.site-header .seg").evaluate((s) => { s.scrollLeft = s.scrollWidth; });
      await page.waitForFunction(() => {
        const seg = document.querySelector("header.site-header .seg");
        const r = seg.lastElementChild.getBoundingClientRect();
        const s = seg.getBoundingClientRect();
        return r.left >= s.left - 0.5 && r.right <= s.right + 0.5;
      });
      assert.equal((await last.innerText()).trim(), uk.guides.navGuides);
    });
  });
});

describe("aria-current on the right tab (WEB-85)", () => {
  const CASES = [["/", "/"], ["/dlia-kliientiv", "/dlia-kliientiv"], ["/dlia-maistriv", "/dlia-maistriv"], ["/porady", "/porady"], [GUIDE, "/porady"], ["/privacy", null], ["/terms", null], ["/support", null], ["/delete-account", null]];
  test(`${CASES.length} pages @360: exactly the expected tab is current, none on legal pages`, async () => {
    await withPage({ width: 360 }, async (page) => {
      for (const [path, cur] of CASES) {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        const got = await page.locator('header.site-header .seg-link[aria-current="page"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
        assert.deepEqual(got, cur ? [cur] : [], path);
      }
    });
  });
});

describe("no help links in the header at any width, both stay in the footer (WEB-85/86, W077)", () => {
  for (const width of [360, 1280])
    test(`@${width}: header has no /support or /delete-account link; the footer has both on ${FOOTER_ROUTES.length} pages`, async () => {
      await withPage({ width }, async (page) => {
        for (const path of FOOTER_ROUTES) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          assert.equal(await page.locator('.site-header a[href="/support"], .site-header a[href="/delete-account"]').count(), 0, `${path}: help link in the header`);
          assert.equal(await page.locator('footer.site-footer a[href="/support"]').count(), 1, `${path}: footer support`);
          assert.equal(await page.locator('footer.site-footer a[href="/delete-account"]').count(), 1, `${path}: footer delete-account`);
        }
      });
    });
});

describe("sticky: row 1 scrolls away, the tab row stays pinned (W077)", () => {
  test("@360 /: after scrolling 600 px the tab row top is at the viewport top (±1) and the logo is above the viewport", async () => {
    await withPage({ width: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("load");
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForFunction(() => window.scrollY >= 590);
      await page.waitForFunction(() => document.querySelector("header.site-header .brand").getBoundingClientRect().bottom <= 0);
      const aud = await page.locator("header.site-header .aud").boundingBox();
      assert.ok(Math.abs(aud.y) <= 1, `.aud top ${aud.y}`);
      const strip = await page.evaluate(() => document.querySelector("header.site-header").getBoundingClientRect().bottom);
      assert.ok(strip >= 56 && strip <= 66, `pinned strip ${strip}px (expected ~57)`);
    });
  });
});

describe("reduced motion (W077)", () => {
  const dur = (page) => page.locator("header.site-header .seg-link").first().evaluate((a) => getComputedStyle(a, "::before").transitionDuration);
  test("@360 reduce: the pill transition computes 0s", async () => {
    await withPage({ width: 360, reducedMotion: "reduce" }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      assert.ok((await dur(page)).split(",").every((x) => parseFloat(x) === 0), await dur(page));
    });
  });
  test("@360 no-preference: the same pill DOES transition (the check above can fail)", async () => {
    await withPage({ width: 360, reducedMotion: "no-preference" }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      assert.ok((await dur(page)).split(",").some((x) => parseFloat(x) > 0), await dur(page));
    });
  });
});

describe("source and build: the burger is gone for good (W077)", () => {
  const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
  const walkAll = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkAll(join(dir, e.name)) : e.name.endsWith(".html") ? [join(dir, e.name)] : []));
  const files = () => walkAll(join(ROOT, "dist", "client")).filter((f) => !f.includes("book-steps")); // the booking-steps fragment is not a page
  test("src: no menu.css, no `menu` prop / burger in HeaderActions, no i18n nav.menu / footer.supportLink keys", () => {
    assert.throws(() => readFileSync(join(ROOT, "src", "styles", "menu.css")), "menu.css still exists");
    assert.doesNotMatch(read("src", "components", "Layout.astro"), /menu\.css|menuCss/);
    const hdr = read("src", "components", "HeaderActions.astro").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(hdr, /<details\b|burger|menu-sheet|has-menu/);
    assert.doesNotMatch(hdr, /\bmenu\b\s*[=,}]/, "a `menu` prop is still destructured");
    assert.equal(uk.nav.menu, undefined, "nav.menu");
    assert.equal(uk.footer.supportLink, undefined, "footer.supportLink");
  });
  test("build: no page carries the burger, the menu sheet, placement=menu or an inline script (the track script is a bundled module)", () => {
    const all = files();
    assert.ok(all.length > 10);
    for (const f of all) {
      const html = readFileSync(f, "utf8");
      assert.doesNotMatch(html, /class="[^"]*\b(burger|menu-sheet|menu-scrim)\b|id="menu-sheet"|data-placement="menu"|\.menu-scrim/, `${f}: burger / menu leftovers`);
      const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, a, b]) => !/\bsrc=/.test(a) && !/ld\+json/.test(a) && b.trim());
      assert.deepEqual(inline.map((m) => m[2].slice(0, 50)), [], `${f}: inline script`);
      assert.doesNotMatch(html, /\son[a-z]+="/, `${f}: on*= attribute`);
    }
    const home = readFileSync(join(ROOT, "dist", "client", "index.html"), "utf8");
    assert.match(home, /<script[^>]*type="module"[^>]*src="\/_astro\/[^"]+\.js"|<script[^>]*src="\/_astro\/[^"]+\.js"[^>]*type="module"/, "/ has no bundled module script");
  });
});

describe("footer B on every info page @360 (WEB-86, W076)", () => {
  const ROUTES = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"];
  const LABELS = [uk.footer.home, uk.footer.forClients, uk.footer.forMasters, uk.footer.guides, uk.footer.supportShort, uk.footer.deleteAccount, uk.footer.privacyShort, uk.footer.termsShort];
  const CURRENT = { "/": "/", "/dlia-kliientiv": "/dlia-kliientiv", "/dlia-maistriv": "/dlia-maistriv", "/porady": "/porady", [GUIDE]: "/porady" };

  test(`every page carries the 8 routes + mailto with i18n labels, correct aria-current, link boxes >= 48 px and non-overlapping rows (${FOOTER_ROUTES.length} pages)`, async () => {
    await withPage({ width: 360 }, async (page) => {
      for (const path of FOOTER_ROUTES) {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        const f = await page.locator("footer.site-footer").evaluate((foot) => {
          const box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
          const lists = [...foot.querySelectorAll(".ft-nav ul")].map((ul) => [...ul.querySelectorAll("a")].map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim(), current: a.getAttribute("aria-current"), ...box(a) })));
          const mail = [...foot.querySelectorAll('a[href^="mailto:"]')].map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim(), ...box(a) }));
          const tile = foot.querySelector(".brand .tile");
          const hTile = document.querySelector("header.site-header .brand .tile");
          return { lists, mail, tileClasses: tile ? [...tile.classList] : null, hdrClasses: hTile ? [...hTile.classList] : null, total: foot.querySelectorAll("a").length };
        });
        assert.equal(f.lists.length, 2, `${path}: two lists`);
        const all = f.lists.flat();
        assert.deepEqual(all.map((l) => l.href), ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"], `${path}: routes in order`);
        assert.deepEqual(all.map((l) => l.text), LABELS, `${path}: labels come from uk.json`);
        assert.deepEqual(f.mail.map((m) => [m.href, m.text]), [[`mailto:${uk.site.supportEmail}`, uk.site.supportEmail]], `${path}: the mailto`);
        assert.deepEqual(all.filter((l) => l.current).map((l) => l.href), CURRENT[path] ? [CURRENT[path]] : [], `${path}: aria-current`);
        for (const l of [...all, ...f.mail]) assert.ok(Math.round(l.h) >= 48 && Math.round(l.w) >= 48, `${path}: «${l.text}» box ${l.w}x${l.h}`);
        for (const col of f.lists) for (let i = 1; i < col.length; i++) assert.ok(col[i].top >= col[i - 1].bottom - 0.5, `${path}: rows «${col[i - 1].text}» and «${col[i].text}» overlap`);
        assert.ok(f.tileClasses?.includes("tile") && f.tileClasses.includes("header"), `${path}: footer logo is not the header tile (${f.tileClasses})`);
        assert.deepEqual(f.tileClasses.filter((c) => c !== "eager"), f.hdrClasses.filter((c) => c !== "eager"), `${path}: footer tile classes differ from the header's`);
      }
    });
  });
});

describe("handshake A on / (W076)", () => {
  test("@360: the two rows with their wells and the «Запис» chip are visible, the phone mockups are hidden and their images are not fetched", async () => {
    await withPage({ width: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      const hs = page.getByRole("list", { name: uk.index.hsPathLabel });
      await hs.waitFor();
      await hs.scrollIntoViewIfNeeded();
      for (const title of [uk.index.hsClientT, uk.index.hsMasterT]) await hs.getByRole("heading", { name: title }).waitFor({ state: "visible" });
      assert.equal(await hs.locator(".icon-well:visible").count(), 2, "two IconWells");
      await hs.getByText(uk.index.hsChip, { exact: true }).waitFor({ state: "visible" });
      const frames = hs.locator(".shot-frame");
      assert.equal(await frames.count(), 2);
      assert.equal(await hs.locator(".shot-frame:visible").count(), 0, "phone mockups are visible");
      assert.equal(await hs.locator("img").evaluateAll((imgs) => imgs.filter((i) => i.currentSrc).length), 0, "hidden mockup images were fetched");
    });
  });

  test("@1280: layout D: the phone mockups are shown and the wells are hidden", async () => {
    await withPage({ width: 1280, height: 900 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      const hs = page.getByRole("list", { name: uk.index.hsPathLabel });
      await hs.scrollIntoViewIfNeeded();
      await hs.locator(".shot-frame").first().waitFor({ state: "visible" });
      assert.equal(await hs.locator(".shot-frame:visible").count(), 2);
      assert.equal(await hs.locator(".icon-well:visible").count(), 0, "wells are shown from 768");
    });
  });
});

describe("no horizontal overflow on the changed routes", () => {
  const OTHER = ["/404", "/book/oksana-ab12"];
  const sizes = [{ width: 320 }, { width: 360 }, { width: 414 }, { width: 740, height: 360 }];
  for (const size of sizes) {
    test(`@${size.width}x${size.height ?? "default"}: ${INFO_ROUTES.length} header routes + ${OTHER.length} others: scrollWidth <= innerWidth`, async () => {
      await withPage(size, async (page) => {
        // the /book fixture shows the master's photo from the mock media origin: answer it locally (a 1x1 PNG) so the page renders with no console error
        await page.context().route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=", "base64") }));
        for (const path of [...INFO_ROUTES, ...OTHER]) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.waitForLoadState("load");
          const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
          assert.ok(m.sw <= m.vw, `${path}: ${m.sw} > ${m.vw}`);
        }
      });
    });
  }
});

describe("axe on the phone header", () => {
  test("/ @320 and /porady @320 (overflowing track): no violations (WCAG 2 A/AA + best-practice)", async () => {
    await withPage({ width: 320 }, async (page) => {
      for (const path of ["/", "/porady"]) {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        if (path === "/porady") await currentInView(page);
        await page.evaluate(AXE);
        const r = await page.evaluate(() => axe.run(document.querySelector("header.site-header"), { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] })); // header only: the page body is mid reveal-fade
        assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`), [], path);
      }
    });
  });
});

describe("text-wrap scoping (W076)", () => {
  test("/404 (not an edge-to-edge page): h1 computes text-wrap «wrap»; / (edge page): «balance»", async () => {
    await withPage({ width: 360 }, async (page) => {
      const tw = () => page.locator("h1").first().evaluate((el) => getComputedStyle(el).textWrap);
      await page.goto(BASE + "/404", { waitUntil: "domcontentloaded" });
      assert.match(await tw(), /^wrap$/, "/404 h1 must not balance");
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      assert.match(await tw(), /balance/, "/ h1 must balance");
    });
  });
});

// ---- Phase 076 checks 11-14 ------------------------------------------------------------------------------------------------------------------------------------------

const TRACKS = [
  { path: "/dlia-kliientiv", label: uk.clients.stepsLabel, track: "ol.swipe-track", items: "ol.swipe-track > li" },
  { path: "/dlia-maistriv", label: uk.b2b.shotsLabel, track: "div.shots-track", items: "div.shots-track > ul.shots-list > li" },
];

describe("swipe tracks @360 (check 11)", () => {
  for (const { path, label, track, items } of TRACKS) {
    test(`${path}: focusable, labelled «${label}», snaps on x, the next card peeks, ArrowRight scrolls it`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("load");
        const el = page.locator(track);
        await el.scrollIntoViewIfNeeded(); // /dlia-maistriv: content-visibility:auto, the cards are not laid out until the track nears the viewport
        // The track is un-skipped on a rendering update after the scroll (measured: ~1 in 6 immediate reads still see the skipped size): wait for the layout, then assert as before.
        await page.waitForFunction((sel) => { const n = document.querySelector(sel); return n.scrollWidth > n.clientWidth + 8; }, track);
        assert.equal(await el.getAttribute("tabindex"), "0", "keyboard-focusable");
        assert.equal(await el.getAttribute("aria-label"), label);
        assert.match(await el.evaluate((n) => getComputedStyle(n).scrollSnapType), /^x (mandatory|proximity)$/);
        assert.ok(await el.evaluate((n) => n.scrollWidth > n.clientWidth + 8), "the track overflows sideways");
        const cards = page.locator(items);
        assert.ok((await cards.count()) >= 2, "at least two cards");
        const second = await cards.nth(1).boundingBox();
        assert.ok(second.x < 360 - 8 && second.x + second.width > 360, `card 2 must peek (x=${second.x}, w=${second.width})`);
        await el.focus();
        const before = await el.evaluate((n) => n.scrollLeft);
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(([sel, b]) => document.querySelector(sel).scrollLeft > b, [track, before]);
      });
    });

    test(`${path}: list semantics intact (items are real <li>) and axe list / listitem / scrollable-region rules are clean`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("load");
        const n = await page.locator(items).count();
        assert.ok(n >= 3, `${n} list items`);
        const roles = await page.locator(items).evaluateAll((els) => els.map((e) => e.getAttribute("role")));
        assert.deepEqual(roles.filter(Boolean), [], "no role override on the <li>");
        await page.evaluate(AXE);
        const r = await page.evaluate(() => axe.run(document, { runOnly: { type: "rule", values: ["list", "listitem", "scrollable-region-focusable", "aria-allowed-role", "aria-allowed-attr"] } }));
        assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(" ")).join(" | ")}`), []);
      });
    });
  }
});

describe("viewport-fit=cover only on the edge pages (check 12)", () => {
  const EDGE = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", GUIDE, "/privacy", "/terms", "/support", "/delete-account"];
  const NOT_EDGE = ["/404", "/book-steps/salon"];
  const viewport = async (path) => {
    const res = await fetch(BASE + path);
    const html = await res.text();
    return /<meta name="viewport" content="([^"]*)"/.exec(html)?.[1];
  };
  test(`viewport meta has viewport-fit=cover on ${EDGE.length} edge pages`, async () => {
    for (const path of EDGE) assert.match((await viewport(path)) ?? "", /viewport-fit=cover/, path);
  });
  test("viewport meta stays plain on the SSR booking link pages /book/{slug} and /book/s/{slug} (mock backend fixtures)", async () => {
    for (const path of ["/book/oksana-ab12", "/book/s/lavanda-1111"]) {
      const v = await viewport(path);
      assert.equal(v, "width=device-width, initial-scale=1", `${path}: ${v}`);
      assert.ok(!/viewport-fit/.test(v), path);
    }
  });
  test("viewport meta stays plain on /404 and the booking-steps fragment has none", async () => {
    assert.equal(await viewport("/404"), "width=device-width, initial-scale=1");
    assert.equal(await viewport("/book-steps/salon"), undefined);
  });
});

describe("home hero posters (check 12, decision D2)", () => {
  test("/: poster 1 is eager + fetchpriority high, poster 2 is eager + fetchpriority low, the rest of the page stays lazy", async () => {
    const html = await (await fetch(BASE + "/")).text();
    const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((i) => !/logo\./.test(i));
    const attr = (i, n) => new RegExp(`\\s${n}="([^"]*)"`).exec(i)?.[1];
    assert.deepEqual([attr(imgs[0], "loading"), attr(imgs[0], "fetchpriority")], ["eager", "high"], "poster 1");
    assert.deepEqual([attr(imgs[1], "loading"), attr(imgs[1], "fetchpriority")], ["eager", "low"], "poster 2");
    for (const i of imgs.slice(2)) assert.equal(attr(i, "fetchpriority"), undefined, `unexpected priority hint: ${i.slice(0, 80)}`);
    assert.equal(imgs.filter((i) => attr(i, "fetchpriority") === "high").length, 1, "exactly one high-priority image");
  });
});

describe("Nunito Latin arrives after window load on the image-LCP pages (phase 076 deferLatin)", () => {
  for (const path of ["/", "/dlia-kliientiv", "/dlia-maistriv"])
    test(`${path}: after load the Latin face is loaded, and it was requested no earlier than the load event`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "load" });
        await page.waitForFunction(() => [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Nunito" && /^U\+0-A0,/.test(f.unicodeRange) && f.status === "loaded"));
        // check() is vacuously true while no Nunito face covers "Abc": the deferred sheet must be applied (basic face loaded above) and the faces for Latin text fetchable
        assert.equal(await page.evaluate(async () => (await document.fonts.load("16px Nunito", "Abc 123"), document.fonts.check("16px Nunito", "Abc 123"))), true);
        const t = await page.evaluate(() => ({
          loadStart: performance.getEntriesByType("navigation")[0].loadEventStart,
          latin: performance.getEntriesByType("resource").filter((r) => /nunito-latin-.*\.woff2/.test(r.name)).map((r) => r.startTime),
        }));
        assert.ok(t.latin.length > 0, "no Nunito Latin request at all");
        for (const s of t.latin) assert.ok(s >= t.loadStart, `Nunito Latin requested at ${s} ms, before load (${t.loadStart} ms)`);
      });
    });
});
