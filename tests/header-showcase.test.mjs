// Phase 069 header (WEB-85) layout in Chromium + the wordmark and the ShotFrame showcase (caption copy from uk.json, store backdrop plate = one inline CSS
// background rule with data: URIs). The tab list / aria-current / footer / band markup is in tests/ia-chrome.test.mjs (HTTP, no browser).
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

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const CAPS = Object.entries(uk.shots).filter(([k]) => k.startsWith("cap"));
const SHOWCASE_PAGES = ["/dlia-maistriv"]; // the only route that still renders .showcase cards (home / uses plain ShotFrame phones since phase 071)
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

describe("header tabs (WEB-85): all tabs visible, no page horizontal scroll, the track scrolls inside itself", () => {
  for (const width of [320, 360]) {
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

  for (const [width, short] of [[360, true], [412, true], [599, true], [600, false], [1280, false]]) {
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
  test("/ @360: after scrolling, the logo row has left the screen and the tab row is pinned to the top", async () => {
    await atWidth(360, async (page) => {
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

describe("ShotFrame showcase: captions come from uk.json", () => {
  test("uk.json carries the five showcase caption keys, all non-empty", () => {
    assert.deepEqual(CAPS.map(([k]) => k).sort(), ["capCalendar", "capPickTime", "capProfile", "capSalon", "capSearch"]);
    for (const [k, v] of CAPS) assert.ok(typeof v === "string" && v.length > 3, `uk.shots.${k} is empty`);
  });

  for (const [path, keys] of [
    ["/dlia-maistriv", ["capCalendar", "capPickTime", "capSalon", "capProfile"]],
  ]) {
    test(`${path}: the served showcase captions are exactly ${[...new Set(keys)].join(", ")} (uk.json copy)`, async () => {
      const { body } = await rawRequest(path);
      const caps = [...body.matchAll(/<p class="shot-cap"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1]));
      assert.deepEqual([...caps].sort(), keys.map((k) => uk.shots[k]).sort());
    });
  }

  test("/dlia-maistriv @1280: every caption is visible above its phone inside the raised card", async () => {
    const { context, page } = await open(browser, { width: 1280 });
    try {
      await page.goto(BASE + "/dlia-maistriv", { waitUntil: "domcontentloaded" });
      const caps = page.locator(".showcase .shot-cap");
      const n = await caps.count();
      assert.equal(n, 4);
      for (let i = 0; i < n; i++) {
        const r = await caps.nth(i).evaluate((el) => {
          const c = el.getBoundingClientRect();
          const p = el.parentElement.querySelector(".phone").getBoundingClientRect();
          return { w: c.width, h: c.height, above: c.bottom <= p.top + 1 };
        });
        assert.ok(r.w > 0 && r.h > 0 && r.above, `caption ${i} not visible above its phone: ${JSON.stringify(r)}`);
      }
    } finally {
      await context.close();
    }
  });
});

describe("ShotFrame showcase: the store backdrop plate", () => {
  for (const path of SHOWCASE_PAGES) {
    test(`${path}: the plate is ONE inline CSS rule with data: URIs (AVIF, a plain url(), no image-set), no <img>, no request, never preloaded`, async () => {
      const { body } = await rawRequest(path);
      const frames = body.split(/<div class="shot-frame showcase/).slice(1);
      assert.ok(frames.length >= 4, `${frames.length} showcase frames`);
      const rules = body.match(/\.showcase\{background-image:url\("data:image\/avif;base64,[^"]+"\)\}/g) ?? [];
      assert.equal(rules.length, 1, "one plate rule per page");
      // Chrome ignores low-entropy images (< 0.05 bits per displayed pixel) as LCP candidates: the plate must stay tiny. Smallest hero card 259 x 460 px (360, DPR 1) = 119,140 px.
      for (const [, mime, b64] of rules[0].matchAll(/data:image\/(avif|webp);base64,([^"]+)/g)) {
        const bytes = Buffer.from(b64, "base64").length;
        assert.ok(bytes <= 1024, `${mime} plate ${bytes} B (> 1 KB)`);
        assert.ok((bytes * 8) / (259 * 460) < 0.05, `${mime} plate ${((bytes * 8) / (259 * 460)).toFixed(3)} bits per pixel (LCP threshold 0.05)`);
      }
      assert.ok(rules[0].length < 2_000, `plate rule ${rules[0].length} B`);
      assert.equal(/shot-bg/.test(body), false, "the plate is no <img> any more (a file would be the page's LCP candidate)");
      assert.doesNotMatch(body, /<link[^>]*rel="preload"[^>]*store-background/);
      assert.doesNotMatch(body, /store-background[^"]*\.(avif|webp)/, "no plate file is referenced");
    });
  }

  for (const width of [360, 767, 1280]) {
    test(`/dlia-maistriv @${width}: every showcase card paints the plate (a background image) and no plate file is requested`, async () => {
      const { context, page } = await open(browser, { width, height: 900 });
      try {
        const urls = [];
        page.on("request", (r) => /store-background/.test(r.url()) && urls.push(r.url()));
        await page.goto(BASE + "/dlia-maistriv", { waitUntil: "load" });
        const info = await page.evaluate(() =>
          [...document.querySelectorAll(".showcase")].map((f) => {
            const cs = getComputedStyle(f);
            return { img: /^image-set|^url\(|data:image/.test(cs.backgroundImage), size: cs.backgroundSize, w: f.getBoundingClientRect().width > 0 };
          }),
        );
        assert.ok(info.length >= 4, "no showcase cards found");
        for (const i of info) assert.deepEqual(i, { img: true, size: "100% 100%", w: true });
        assert.deepEqual(urls, []);
      } finally {
        await context.close();
      }
    });
  }
});
