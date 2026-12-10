// Phase 069 header (WEB-85) layout in Chromium + the wordmark, and (phase 072) guards that the ShotFrame showcase / caption / store-plate feature stays removed. The tab list / aria-current / footer / band markup is in tests/ia-chrome.test.mjs (HTTP, no browser).
// Layout checks run Chromium on localhost (no external network, waits on conditions only). One browser context per width, reused for every route:
// the old per-route-per-width contexts took 280 s.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const GUIDE = "/porady/yak-zapysatysia-do-maistra-onlain";
const ROUTES = ["/", "/dlia-maistriv", "/porady", GUIDE, "/privacy"];
const TAB_HREFS = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady"];

/** Run `fn(page)` in ONE context at `width`; always closes it. */
async function atWidth(width, fn, opts = {}) {
  const { context, page, problems } = await open(browser, { width, ...opts });
  try {
    await fn(page);
    assert.deepEqual(problems, [], "console/page errors");
  } finally {
    await context.close();
  }
}

// Boxes of the header parts; null = not rendered (display:none or zero box).
const headerState = (page) =>
  page.evaluate(() => {
    const box = (el) => {
      if (!el || getComputedStyle(el).display === "none") return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height } : null;
    };
    const h = document.querySelector("header.site-header");
    const seg = h.querySelector(".seg");
    return {
      tile: box(h.querySelector(".brand .tile")),
      wordmark: box(h.querySelector(".brand .vt-wordmark")),
      store: box(h.querySelector("a.hdr-btn")),
      seg: box(seg),
      segScroll: { scrollWidth: seg.scrollWidth, clientWidth: seg.clientWidth },
      tabs: [...seg.querySelectorAll("a.seg-link")].map((a) => ({ href: a.getAttribute("href"), text: a.innerText.replace(/\s+/g, " ").trim(), more: box(a.querySelector(".seg-more")), box: box(a) })),
      docWidth: document.documentElement.scrollWidth,
      vw: window.innerWidth,
    };
  });

describe("header tabs (WEB-85, W077): all tabs rendered at every width, no page horizontal scroll, no burger", () => {
  for (const width of [320, 360, 412, 600, 767]) {
    test(`@${width}: the tab track is rendered (no burger), the page does not scroll sideways`, async () => {
      await atWidth(width, async (page) => {
        for (const path of ROUTES) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.locator("header.site-header a.hdr-btn").waitFor();
          const b = await headerState(page);
          assert.ok(b.seg, `${path}: tab track missing below 768`);
          assert.deepEqual(b.tabs.map((t) => t.href), TAB_HREFS, `${path}: tab order`);
          assert.equal(await page.locator("header.site-header summary.burger").count(), 0, `${path}: burger present`);
          assert.ok(b.store.right <= b.vw && b.docWidth <= b.vw, `${path}: overflow`);
        }
      });
    });
  }

  for (const width of [768]) {
    test(`@${width}: every tab is rendered and >= 48 px tall, the page does not scroll sideways, on ${ROUTES.length} routes`, async () => {
      await atWidth(width, async (page) => {
        for (const path of ROUTES) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.locator("header.site-header a.hdr-btn").waitFor();
          const b = await headerState(page);
          assert.deepEqual(b.tabs.map((t) => t.href), TAB_HREFS, `${path}: tab order`);
          for (const t of b.tabs) {
            assert.ok(t.box, `${path}: tab «${t.href}» is hidden`);
            assert.ok(t.box.h >= 48, `${path}: tab «${t.href}» ${t.box.h}px tall`);
          }
          assert.ok(b.tile && b.store, `${path}: logo tile and store button visible`);
          assert.ok(b.store.right <= b.vw, `${path}: store button leaves the viewport`);
          assert.ok(b.seg.right <= b.vw + 0.5 && b.seg.left >= -0.5, `${path}: tab track leaves the viewport`);
          assert.ok(b.docWidth <= b.vw, `${path}: horizontal page scroll ${b.docWidth} > ${b.vw}`);
          assert.equal(b.wordmark === null, width < 360, `${path}: wordmark visibility at ${width}`);
        }
      });
    });

    test(`@${width}: scrolling the track to its end reaches the last tab and the page still does not scroll sideways`, async () => {
      await atWidth(width, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await page.locator("header.site-header .seg").waitFor();
        const r = await page.evaluate(() => {
          const seg = document.querySelector("header.site-header .seg");
          const overflow = getComputedStyle(seg).overflowX;
          seg.scrollLeft = seg.scrollWidth;
          const last = seg.querySelector("li:last-child a").getBoundingClientRect();
          const s = seg.getBoundingClientRect();
          return { overflow, lastRight: last.right, segRight: s.right, pageX: window.scrollX, doc: document.documentElement.scrollWidth, vw: window.innerWidth };
        });
        assert.equal(r.overflow, "auto", "the track must scroll inside itself");
        assert.ok(r.lastRight <= r.segRight + 1, `the last tab is cut off (${r.lastRight} > ${r.segRight})`);
        assert.equal(r.pageX, 0);
        assert.ok(r.doc <= r.vw);
      });
    });
  }

  for (const [width, short] of [[768, false], [1280, false]]) {
    test(`/ @${width}: «${uk.nav.masters}» ${short ? "alone" : `with «${uk.nav.mastersMore}»`}`, async () => {
      await atWidth(width, async (page) => {
        await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
        await page.locator("header.site-header a.hdr-btn").waitFor();
        const b = await headerState(page);
        const masters = b.tabs.find((t) => t.href === "/dlia-maistriv");
        assert.equal(masters.more === null, short, `tail visibility: ${JSON.stringify(masters)}`);
        assert.equal(masters.text, short ? uk.nav.masters : `${uk.nav.masters} ${uk.nav.mastersMore}`);
        assert.ok(b.tabs.every((t) => t.box), "a tab is hidden");
        assert.ok(b.docWidth <= b.vw);
      });
    });
  }

  test("/ @1280: logo, tab track and store button share one row (one-row header from 1024 px)", async () => {
    await atWidth(1280, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.locator("header.site-header a.hdr-btn").waitFor();
      const b = await headerState(page);
      const mid = (x) => (x.top + x.bottom) / 2;
      for (const x of [b.tile, b.seg, b.store]) assert.ok(mid(x) > b.seg.top && mid(x) < b.seg.bottom, `not in one row: ${JSON.stringify(b)}`);
      assert.ok(b.tile.right <= b.seg.left && b.seg.right <= b.store.left, "order: logo, tabs, store button");
    });
  });
});

describe("sticky header (WEB-85)", () => {
  test("/ @360: after scrolling, the logo row has left the screen and the tab row is pinned to the top (W077)", async () => {
    await atWidth(360, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.locator("header.site-header .seg").waitFor();
      await page.evaluate(() => window.scrollTo(0, 800));
      await page.waitForFunction(() => window.scrollY >= 800);
      const r = await page.evaluate(() => ({
        brandBottom: document.querySelector("header.site-header .brand").getBoundingClientRect().bottom,
        segTop: document.querySelector("header.site-header .seg").getBoundingClientRect().top,
      }));
      assert.ok(r.brandBottom <= 0, `logo row still visible (${r.brandBottom})`);
      assert.ok(r.segTop >= -1 && r.segTop <= 2, `tab row not pinned (${r.segTop})`);
    });
  });

  test("/ @768: after scrolling, the logo row has left the screen and the tab row is pinned to the top", async () => {
    await atWidth(768, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.locator("header.site-header .seg").waitFor();
      await page.evaluate(() => window.scrollTo(0, 800));
      await page.waitForFunction(() => window.scrollY >= 800);
      const r = await page.evaluate(() => ({
        brandBottom: document.querySelector("header.site-header .brand").getBoundingClientRect().bottom,
        segTop: document.querySelector("header.site-header .seg").getBoundingClientRect().top,
        segBottom: document.querySelector("header.site-header .seg").getBoundingClientRect().bottom,
      }));
      assert.ok(r.brandBottom <= 0, `logo row still visible (${r.brandBottom})`);
      assert.ok(r.segTop >= 0 && r.segBottom > 40 && r.segTop < 20, `tab row is not pinned at the top: ${JSON.stringify(r)}`);
    });
  });

  test("/ @1280: after scrolling, the whole header row stays at the top", async () => {
    await atWidth(1280, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.locator("header.site-header .seg").waitFor();
      await page.evaluate(() => window.scrollTo(0, 800));
      await page.waitForFunction(() => window.scrollY >= 800);
      const top = await page.evaluate(() => document.querySelector("header.site-header").getBoundingClientRect().top);
      assert.ok(Math.abs(top) < 1, `header top ${top}`);
    });
  });
});

describe("wordmark is uppercase on every page", () => {
  for (const [path, width] of [["/", 360], ["/dlia-maistriv", 1280], ["/404", 360], ["/404", 1280]]) {
    test(`${path} @${width}: the header wordmark renders «${uk.site.name.toUpperCase()}» (text-transform: uppercase)`, async () => {
      const { context, page } = await open(browser, { width });
      try {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        const wm = page.locator("header.site-header .brand .vt-wordmark");
        await wm.waitFor({ state: width < 360 ? "attached" : "visible" });
        assert.equal(await wm.evaluate((el) => getComputedStyle(el).textTransform), "uppercase");
        assert.equal(await wm.evaluate((el) => el.textContent), uk.site.name);
        assert.equal(await wm.evaluate((el) => el.innerText), uk.site.name.toUpperCase());
      } finally {
        await context.close();
      }
    });
  }
});

// The showcase card / caption / store-plate feature was removed in phase 072 (ShotPlate.astro deleted, ShotFrame caption branch gone). These guard against its return.
describe("ShotFrame showcase feature is gone (phase 072)", () => {
  const SITE_PAGES = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", GUIDE, "/privacy"];
  for (const path of SITE_PAGES) {
    test(`${path}: no .showcase card, no .shot-cap caption, no data-URI plate rule`, async () => {
      const { body } = await rawRequest(path);
      assert.doesNotMatch(body, /class="[^"]*\bshowcase\b/, "a .showcase element is rendered");
      assert.doesNotMatch(body, /\.showcase\s*\{/, "a .showcase CSS rule is emitted");
      assert.doesNotMatch(body, /shot-cap/, "a .shot-cap caption is rendered");
      assert.doesNotMatch(body, /background-image:url\("data:image\/avif/, "the data-URI plate rule is back");
    });
  }

  test("uk.json no longer carries the removed showcase captions (shots.capCalendar / capPickTime / capSalon / capProfile, shots.calendar)", () => {
    for (const k of ["capCalendar", "capPickTime", "capSalon", "capProfile", "calendar"]) assert.equal(k in uk.shots, false, `uk.shots.${k} is back`);
  });

  test("the /dlia-kliientiv hero caption is gone at every width (shots.capSearch removed, W076)", async () => {
    assert.equal("capSearch" in uk.shots, false, "uk.shots.capSearch is back");
    const { body } = await rawRequest("/dlia-kliientiv");
    const hero = body.match(/<section class="hero"[\s\S]*?<\/section>/)[0];
    assert.doesNotMatch(hero, /<figcaption/, "the hero has a figcaption");
    assert.match(hero, new RegExp(`alt="${uk.shots.search.slice(0, 20)}`), "hero image alt missing");
  });
});
