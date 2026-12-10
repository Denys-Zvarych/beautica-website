// Phone frame QA (phase 056): the rounded screen corners of every ShotFrame phone (pixel level), the backdrop plate and the hero image staying out of
// the way of the LCP, and the 80 KB admin-catalog HTML guard staying wired. App screenshots are final: nothing here looks at their content.
// Layout/pixel checks run Chromium on localhost (no external network, reduced motion = no reveal fade, waits on conditions only).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, rawRequest, requireBase } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

// Rendered (non-zero box) phones per route and width. /dlia-maistriv (phase 072): the hero and the gallery are plain posters (no .phone); only the closing band shows phones (CtaBand lays out 0 / 1 / 2).
// /: the 2 handshake phones from 768 px (W076 handshake A: not displayed below 768) + the 2 CtaBand phones as the band lays them out (CtaBand hides some below 1024 px, preview D).
const PAGES = { "/": { 360: 0, 768: 3, 1280: 4 }, "/dlia-maistriv": { 360: 0, 768: 1, 1280: 2 } };
const WIDTHS = [360, 768, 1280];
const BEZEL_TOLERANCE = 10; // per channel; the bezel is one flat colour, an app screenshot or the screen's backdrop is far lighter

describe("phone frame: rounded screen corners (2x DPR pixel check)", () => {
  for (const [path, byWidth] of Object.entries(PAGES)) {
    for (const width of WIDTHS) {
      const phones = byWidth[width];
      test(`${path} @${width}: all ${phones} phones show bezel colour, not screenshot, just inside each screen corner outside its rounded arc`, async () => {
        const { context, page } = await open(browser, { width, height: 900, deviceScaleFactor: 2, reducedMotion: "reduce" });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const screens = page.locator(".phone .screen:visible");
          if (phones > 0) await screens.first().waitFor({ state: "visible" });
          const n = await screens.count();
          assert.equal(n, phones, `${path} @${width}: ${n} rendered phones`);
          if (phones === 0) return; // posters only at this width: nothing to pixel-check
          for (let i = 0; i < n; i++) {
            const screen = screens.nth(i);
            await screen.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
            const meta = await screen.evaluate((el) => {
              const cs = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return { radius: parseFloat(cs.borderTopLeftRadius), l: r.left, t: r.top, w: r.width, h: r.height, bezel: getComputedStyle(el.closest(".body")).backgroundColor, vw: innerWidth, vh: innerHeight };
            });
            assert.ok(meta.w > 0, `phone ${i} has no box`);
            assert.ok(meta.l >= 0 && meta.l + meta.w <= meta.vw && meta.t >= 0 && meta.t + meta.h <= meta.vh, `phone ${i} is not fully inside the viewport: ${JSON.stringify(meta)}`);
            // `rgb(r, g, b)` or `color(srgb r g b)` (0..1), whatever color-mix computes to.
            const nums = meta.bezel.match(/[\d.]+/g).slice(0, 3).map(Number);
            const bezel = meta.bezel.startsWith("color(") ? nums.map((v) => v * 255) : nums;
            // The frame's geometry: screen radius 68 of a 680 px screen = 10% of its width.
            assert.ok(Math.abs(meta.radius / meta.w - 0.1) < 0.01, `phone ${i}: screen radius ${meta.radius}px of ${meta.w}px`);
            // Clip on whole CSS px around the screen (an element screenshot rounds the box outwards by up to a px and would sample the golden edge).
            const x0 = Math.floor(meta.l) - 4;
            const y0 = Math.floor(meta.t) - 4;
            const png = await page.screenshot({ clip: { x: x0, y: y0, width: Math.ceil(meta.w) + 8, height: Math.ceil(meta.h) + 8 }, animations: "disabled" });
            const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
            const px = (x, y) => [0, 1, 2].map((c) => data[(y * info.width + x) * info.channels + c]);
            // Inset 0.18 x radius on both axes from the screen's bounding-box corner (device px): the screen arc is 0.29 x radius in, the phone's golden edge ~0.07 x radius in,
            // so this point lies between them = the bezel, and is screenshot content if the screen is square-cornered.
            const inset = Math.round(0.18 * meta.radius * 2);
            const L = Math.ceil((meta.l - x0) * 2) + inset;
            const T = Math.ceil((meta.t - y0) * 2) + inset;
            const R = Math.floor((meta.l + meta.w - x0) * 2) - 1 - inset;
            const B = Math.floor((meta.t + meta.h - y0) * 2) - 1 - inset;
            const corners = { topLeft: [L, T], topRight: [R, T], bottomLeft: [L, B], bottomRight: [R, B] };
            for (const [name, [x, y]] of Object.entries(corners)) {
              const got = px(x, y);
              const off = got.map((v, c) => Math.abs(v - bezel[c]));
              assert.ok(Math.max(...off) <= BEZEL_TOLERANCE, `phone ${i} ${name} corner is rgb(${got}) not bezel rgb(${bezel.map(Math.round)}): the screen is not rounded`);
            }
            meta.bezel = bezel;
            const mid = px(Math.floor(info.width / 2), Math.floor(info.height / 2));
            assert.ok(Math.max(...mid.map((v, c) => Math.abs(v - meta.bezel[c]))) > 40, `phone ${i}: centre equals the bezel colour`);
          }
        } finally {
          await context.close();
        }
      });
    }
  }
});

describe("the hero image is the only LCP candidate (no data: plate, no preload)", () => {
  for (const path of Object.keys(PAGES)) {
    for (const width of [360, 1280]) {
      test(`${path} @${width}: the LCP entry is a built hero image (/_astro/) or text, never a data: URL, and no plate file is requested`, async () => {
        const { context, page } = await open(browser, { width, height: 900 });
        try {
          const urls = [];
          page.on("request", (r) => /store-background/.test(r.url()) && urls.push(r.url()));
          await page.addInitScript(() => {
            window.__lcp = [];
            new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lcp.push({ url: e.url, tag: e.element?.tagName ?? "", cls: e.element?.className ?? "", size: e.size }))).observe({ type: "largest-contentful-paint", buffered: true });
          });
          await page.goto(BASE + path, { waitUntil: "load" });
          await page.locator(".hero img").first().evaluate((img) => img.decode()); // the hero image is painted from here on
          await page.waitForFunction(() => window.__lcp.length > 0);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // let the paint that follows the decode report its entry
          // Only the FINAL candidate counts (it is what Lighthouse reports).
          const last = (await page.evaluate(() => window.__lcp)).at(-1);
          assert.ok(!last.url.startsWith("data:"), `the LCP is a data: URL: ${last.tag}.${last.cls}`);
          assert.ok(last.url === "" || /\/_astro\//.test(last.url), `the LCP image is not a built asset: ${last.url}`); // "" = text
          assert.deepEqual(urls, []);
        } finally {
          await context.close();
        }
      });
    }

    test(`${path}: ONE hero image is eager + fetchpriority=high, every other phone image is lazy without a priority hint, no preload of a plate`, async () => {
      const { body } = await rawRequest(path);
      const main = body.match(/<main[\s\S]*?<\/main>/)[0];
      const imgs = [...main.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]).filter((t) => /_astro\//.test(t));
      const hero = imgs.filter((t) => /fetchpriority="high"/.test(t));
      assert.equal(hero.length, 1, `${hero.length} images with fetchpriority=high`);
      assert.match(hero[0], /loading="eager"/);
      assert.equal(imgs.indexOf(hero[0]), 0, "the hero image is not the first image of <main>");
      const rest = imgs.filter((t) => t !== hero[0]);
      assert.ok(rest.length >= 3, `${rest.length} further phone images`);
      // W076 D2: the home duo's second poster is above the fold: eager + fetchpriority=low (it must not compete with the LCP poster). Every other image is lazy.
      const eagerLow = rest.filter((t) => /loading="eager"/.test(t));
      assert.ok(eagerLow.length <= 1, `${eagerLow.length} further eager images`);
      for (const t of eagerLow) assert.match(t, /fetchpriority="low"/, t);
      for (const t of rest.filter((t) => !eagerLow.includes(t))) assert.match(t, /loading="lazy"/, t);
      for (const t of rest) assert.doesNotMatch(t, /fetchpriority="high"/, t);
      assert.doesNotMatch(body, /<link[^>]*rel="preload"[^>]*(store-background|as="image")/);
    });
  }
});

describe("admin catalog HTML size guard stays wired", () => {
  test("tests/admin-catalog.test.mjs asserts < 80_000 B on page 1 and CI's `npm test` does not exclude it", () => {
    const spec = readFileSync(new URL("./admin-catalog.test.mjs", import.meta.url), "utf8");
    assert.match(spec, /Buffer\.byteLength\(r\.html\) < 80_000/);
    const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
    const exclude = ci.match(/TEST_EXCLUDE:\s*(.*)/)?.[1] ?? "";
    assert.doesNotMatch(exclude, /admin-catalog/, "CI excludes the admin-catalog spec");
  });
});
