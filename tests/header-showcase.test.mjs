// Pixel-match pass QA: the phone header in one row (< 500 px, wordmark gone < 360 px), the uppercase wordmark on every page (/404 included),
// and the ShotFrame showcase (caption copy from uk.json, store backdrop plate = one inline CSS background rule with data: URIs).
// HTTP checks read the served HTML; layout checks run Chromium on localhost (no external network, waits on conditions only).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const HEADER_PAGES = ["/", "/dlia-maistriv"];
const ONE_ROW_WIDTHS = [360, 375, 400, 412, 430, 480, 500];
const CAPS = Object.entries(uk.shots).filter(([k]) => k.startsWith("cap"));
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

// Boxes of the four header items; null = not rendered (display:none).
async function headerBoxes(page) {
  return page.evaluate(() => {
    const box = (el) => {
      if (!el || getComputedStyle(el).display === "none") return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
    };
    const h = document.querySelector("header.site-header");
    return {
      bar: box(h.querySelector(".bar")),
      tile: box(h.querySelector(".brand .tile")),
      wordmark: box(h.querySelector(".brand .vt-wordmark")),
      forMasters: box(h.querySelector("nav a")),
      download: box(h.querySelector("a.hdr-cta")),
      docWidth: document.documentElement.scrollWidth,
      vw: window.innerWidth,
    };
  });
}

// Same row = every item's vertical centre lies inside every other item's vertical span.
const sameRow = (items) => items.every((a) => items.every((b) => (a.top + a.bottom) / 2 > b.top && (a.top + a.bottom) / 2 < b.bottom));

describe("phone header: one row, nothing wider than the viewport", () => {
  for (const path of HEADER_PAGES) {
    for (const width of ONE_ROW_WIDTHS) {
      test(`${path} @${width}: tile, «BEAUTICA», «${uk.header.forMasters}» and «${uk.header.download}» are visible in one row, no overflow`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.locator("header.site-header a.hdr-cta").waitFor();
          const b = await headerBoxes(page);
          for (const k of ["tile", "wordmark", "forMasters", "download"]) assert.ok(b[k], `${k} is not visible`);
          assert.ok(sameRow([b.tile, b.wordmark, b.forMasters, b.download]), `header wraps onto two rows: ${JSON.stringify(b)}`);
          assert.ok(b.wordmark.right <= b.forMasters.left + 0.5, "wordmark overlaps «Для майстрів»");
          assert.ok(b.forMasters.right <= b.download.left + 0.5, "«Для майстрів» overlaps the download chip");
          assert.ok(b.download.right <= b.vw, `download chip leaves the viewport (${b.download.right} > ${b.vw})`);
          assert.ok(b.docWidth <= b.vw, `horizontal scroll: document ${b.docWidth} > viewport ${b.vw}`);
        } finally {
          await context.close();
        }
      });
    }
  }

  test("/ @320 (below --vt-bp-compact): the wordmark is hidden, tile + «Для майстрів» + «Завантажити» stay visible in one row, no overflow", async () => {
    const { context, page } = await open(browser, { width: 320 });
    try {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await page.locator("header.site-header a.hdr-cta").waitFor();
      const b = await headerBoxes(page);
      assert.equal(b.wordmark, null, "wordmark must be hidden below 360 px");
      for (const k of ["tile", "forMasters", "download"]) assert.ok(b[k], `${k} is not visible`);
      assert.ok(sameRow([b.tile, b.forMasters, b.download]), `header wraps: ${JSON.stringify(b)}`);
      assert.ok(b.download.right <= b.vw && b.docWidth <= b.vw, "overflow at 320");
      // the brand link keeps an accessible name while the wordmark is hidden
      assert.equal(await page.locator("header.site-header a.brand").getAttribute("aria-label"), uk.a11y.home);
    } finally {
      await context.close();
    }
  });
});

describe("«Поради» header link (phase 064): wide screens only", () => {
  const guidesBox = (page) =>
    page.evaluate(() => {
      const h = document.querySelector("header.site-header");
      const a = [...h.querySelectorAll("nav a")].find((x) => x.getAttribute("href") === "/porady");
      const box = (el) => {
        if (!el || el.offsetParent === null) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height } : null;
      };
      return { guides: box(a), masters: box(h.querySelector("nav a")), download: box(h.querySelector("a.hdr-cta")), docWidth: document.documentElement.scrollWidth, vw: window.innerWidth };
    });
  for (const path of HEADER_PAGES) {
    for (const width of [360, 412, 500, 599]) {
      test(`${path} @${width}: «${uk.guides.navGuides}» is hidden`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.locator("header.site-header a.hdr-cta").waitFor();
          assert.equal((await guidesBox(page)).guides, null);
        } finally {
          await context.close();
        }
      });
    }
    for (const width of [600, 768, 1280]) {
      test(`${path} @${width}: «${uk.guides.navGuides}» is visible after «${uk.header.forMasters}», before the chip, one row, >= 48 px`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.locator("header.site-header a.hdr-cta").waitFor();
          const b = await guidesBox(page);
          assert.ok(b.guides, "«Поради» is not visible");
          assert.ok(b.guides.h >= 48 && b.guides.w >= 48, `target ${b.guides.w}x${b.guides.h} < 48`);
          assert.ok(sameRow([b.masters, b.guides, b.download]), `header wraps: ${JSON.stringify(b)}`);
          assert.ok(b.masters.right <= b.guides.left + 0.5 && b.guides.right <= b.download.left + 0.5, "order/overlap: masters, guides, chip");
          assert.ok(b.docWidth <= b.vw, "horizontal scroll");
        } finally {
          await context.close();
        }
      });
    }
  }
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
    ["/", ["capSearch", "capSearch", "capProfile", "capPickTime", "capCalendar"]],
    ["/dlia-maistriv", ["capCalendar", "capPickTime", "capSalon", "capProfile"]],
  ]) {
    test(`${path}: the served showcase captions are exactly ${[...new Set(keys)].join(", ")} (uk.json copy)`, async () => {
      const { body } = await rawRequest(path);
      const caps = [...body.matchAll(/<p class="shot-cap"[^>]*>([\s\S]*?)<\/p>/g)].map((m) => decode(m[1]));
      assert.deepEqual([...caps].sort(), keys.map((k) => uk.shots[k]).sort());
    });
  }

  test("/ @1280: every caption is visible above its phone inside the raised card", async () => {
    const { context, page } = await open(browser, { width: 1280 });
    try {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      const caps = page.locator(".showcase .shot-cap");
      const n = await caps.count();
      assert.equal(n, 5);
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
  for (const path of HEADER_PAGES) {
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
    test(`/ @${width}: every showcase card paints the plate (a background image) and no plate file is requested`, async () => {
      const { context, page } = await open(browser, { width, height: 900 });
      try {
        const urls = [];
        page.on("request", (r) => /store-background/.test(r.url()) && urls.push(r.url()));
        await page.goto(BASE + "/", { waitUntil: "load" });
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
