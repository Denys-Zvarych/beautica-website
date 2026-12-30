// Phase 091: the full-screen photo viewer of both link-page profiles (core cases run on each), with real touch events (CDP), and its history with 089.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./helpers/browser.mjs";
import { bookPage, pickableDay, MASTER_TAB, SVC_ID } from "./helpers/book.mjs";
import { requireBase, BASE, uk } from "./helpers/env.mjs";
import { clampZoom, zoomScroll } from "../src/scripts/booking/photo-viewer.ts";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const copy = uk.book.master;
const URL_ = `${BASE}/book/oksana-ab12`;
const PANEL = `[data-panel='${MASTER_TAB.portfolio}']`;
const position = (n, total = 3) => copy.photoPosition.replace("{n}", n).replace("{total}", total);
const VIEWER_FILE = /\/_astro\/photo-viewer\.[^/]+\.js$/;

async function withPage(opts, fn, slug = "oksana-ab12") {
  const env = await bookPage(browser, slug, { hasTouch: true, path: slug.startsWith("/") ? slug : undefined, ...opts });
  try {
    await fn(env);
    assert.deepEqual(env.problems, []);
  } finally {
    await env.context.close();
  }
}
const portfolioTab = (page) => page.getByRole("tab", { name: copy.tabs.portfolio, exact: true }).click();
const shot = (page, i) => page.locator("[data-prow] a").nth(i);
/** The two pages with the row. `many` = a page whose row holds at least four photos (for the swipe case). */
const SALON = "/book/s/lavanda-1111";
const PAGES = [
  { name: "master", slug: "oksana-ab12", total: 3, many: "rail-8888", manyTotal: 12, label: copy.portfolioRail, tab: portfolioTab },
  { name: "salon", slug: SALON, total: 4, many: SALON, manyTotal: 4, label: uk.book.salon.portfolio, tab: (page) => page.getByRole("tab", { name: uk.book.salon.tabs.about, exact: true }).click() },
];
const dialog = (page) => page.locator("dialog[data-pv]");
const count = (page) => page.locator("[data-pv-count]").innerText();
const isOpen = (page) => dialog(page).evaluate((d) => d.open);
const opened = (page) => page.waitForSelector("dialog[data-pv][open]", { state: "attached" });
const settled = (page) => page.waitForTimeout(350);
const openPhoto = async (page, i = 1) => {
  await shot(page, i).click();
  await opened(page);
  await settled(page);
};
const snapshot = (page) =>
  page.evaluate(() => ({
    open: document.querySelector("dialog[data-pv]").open,
    focus: [...document.querySelectorAll("[data-prow] a")].indexOf(document.activeElement),
    tab: document.querySelector("[data-tab][aria-selected=true]").dataset.tab,
    scroll: scrollY,
    state: history.state,
    url: location.href,
  }));
/** Loads app.ts the way a guest does (intent on the book button). */
const loadBooking = async (page) => {
  const loaded = page.waitForResponse((r) => /\/_astro\/app\./.test(r.url()));
  await page.locator("#book-cta").dispatchEvent("pointerover");
  await loaded;
  await page.waitForTimeout(200);
};

const touch = async (page) => {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  return {
    async move(from, to, steps = 8) {
      await send("touchStart", from);
      for (let s = 1; s <= steps; s++) {
        await send("touchMove", from.map(([x, y], k) => [x + ((to[k][0] - x) * s) / steps, y + ((to[k][1] - y) * s) / steps]));
        await page.waitForTimeout(16);
      }
      await send("touchEnd", []);
      await page.waitForTimeout(600);
    },
    swipeLeft() {
      return this.move([[300, 400]], [[60, 400]]);
    },
    swipeRight() {
      return this.move([[60, 400]], [[300, 400]]);
    },
    async tap(x, y) {
      await send("touchStart", [[x, y]]);
      await send("touchEnd", []);
    },
    async doubleTap(x = 180, y = 400) {
      await this.tap(x, y);
      await page.waitForTimeout(80);
      await this.tap(x, y);
      await page.waitForTimeout(400);
    },
    /** Two fingers around the middle, from `a` to `b` pixels apart. */
    pinch(a, b) {
      return this.move([[180 - a / 2, 400], [180 + a / 2, 400]], [[180 - b / 2, 400], [180 + b / 2, 400]]);
    },
  };
};
/** The zoom of the shown photo, the strip's position and the browser's own page zoom. */
const look = (page) =>
  page.evaluate(() => {
    const strip = document.querySelector("[data-pv-strip]");
    const i = Math.round(strip.scrollLeft / strip.clientWidth);
    const slide = strip.children[i];
    return { i, zoom: slide.firstElementChild.getBoundingClientRect().width / slide.clientWidth, left: slide.scrollLeft, top: slide.scrollTop, strip: strip.scrollLeft / strip.clientWidth, page: visualViewport.scale };
  });
const near = (a, b, eps = 0.02) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

describe("photo viewer", () => {
  for (const p of PAGES) test(`1: ${p.name}: a tap on the second photo: counter, its text, focus on close, same address, page behind inert`, async () => {
    await withPage({}, async ({ page }) => {
      await p.tab(page);
      const url = page.url();
      const before = await page.evaluate(() => history.length);
      await openPhoto(page, 1);
      assert.equal(await count(page), `2 / ${p.total}`);
      assert.equal(await page.getByRole("img", { name: position(2, p.total) }).isVisible(), true);
      assert.equal(await page.getByRole("dialog", { name: p.label }).count(), 1);
      const close = page.getByRole("button", { name: copy.photoClose });
      assert.equal(await close.evaluate((e) => e === document.activeElement), true);
      const box = await close.boundingBox();
      assert.deepEqual([box.width, box.height], [48, 48]);
      assert.equal(await close.locator("svg").evaluate((s) => s.getBoundingClientRect().width > 0), true, "the close icon has a box");
      assert.equal(page.url(), url);
      assert.equal(await page.evaluate(() => history.length), before + 1);
      assert.equal(await page.evaluate(() => (document.querySelector("#book-cta").focus(), document.activeElement.id)), "", "page behind is inert");
    }, p.slug);
  });

  for (const p of PAGES) for (const script of ["before", "after"]) {
    for (const how of ["close button", "Esc", "browser Back"]) {
      test(`2: ${p.name}: ${how}, ${script} the booking script: closed, focus, tab, scroll position and state kept`, async () => {
        await withPage({ height: 420 }, async ({ page }) => {
          await p.tab(page);
          if (script === "after") await loadBooking(page);
          await shot(page, 1).scrollIntoViewIfNeeded();
          await page.evaluate(() => scrollBy(0, 40));
          await settled(page);
          const was = await snapshot(page);
          assert.ok(was.scroll > 0, "the page is scrolled");
          await openPhoto(page, 1);
          if (how === "close button") await page.getByRole("button", { name: copy.photoClose }).click();
          else if (how === "Esc") await page.keyboard.press("Escape");
          else await page.goBack();
          await page.waitForFunction(() => !history.state?.pv && !document.querySelector("dialog[data-pv]").open);
          await settled(page);
          assert.deepEqual(await snapshot(page), { ...was, focus: 1 });
          // the next Back is the page's own again: nothing of the viewer is left in the way
          assert.equal(await page.locator("[data-screen=profile]").isVisible(), true);
        }, p.slug);
      });
    }
  }

  // Only here can the booking steps be seen reacting to the viewer's own step back: a service row gave them a place to return focus to.
  test("2: close button and Esc after a booking was opened from a service row: the booking steps hear nothing, focus and scroll stay on the photo", async () => {
    await withPage({ height: 420 }, async ({ page }) => {
      await loadBooking(page);
      await page.getByRole("tab", { name: copy.tabs.services, exact: true }).click();
      await page.locator(`[data-book-service="${SVC_ID.classic}"]`).click();
      for (const screen of ["date", "services", "profile"]) {
        if (screen !== "date") await page.goBack();
        await page.waitForSelector(`[data-screen=${screen}]:not([hidden])`);
      }
      await portfolioTab(page);
      await shot(page, 1).scrollIntoViewIfNeeded();
      await settled(page);
      const was = await snapshot(page);
      for (const how of ["close button", "Esc"]) {
        await openPhoto(page, 1);
        if (how === "Esc") await page.keyboard.press("Escape");
        else await page.getByRole("button", { name: copy.photoClose }).click();
        await page.waitForFunction(() => !history.state?.pv && !document.querySelector("dialog[data-pv]").open);
        await settled(page);
        assert.deepEqual(await snapshot(page), { ...was, focus: 1 }, how);
      }
    });
  });

  for (const p of PAGES) test(`3: ${p.name}: swipe: one photo per swipe, stops at the ends; → pages; only the shown photo ±1 have a file`, async () => {
    const n = p.manyTotal;
    await withPage({}, async ({ page }) => {
      await p.tab(page);
      await openPhoto(page, 0);
      const t = await touch(page);
      const withSrc = () => page.locator(".pv-slide img").evaluateAll((els) => els.flatMap((e, i) => (e.hasAttribute("src") ? [i] : [])));
      assert.deepEqual(await withSrc(), [0, 1]);
      await t.swipeRight();
      assert.equal(await isOpen(page), true, "a swipe past the first photo is not the browser's Back");
      assert.equal(await count(page), `1 / ${n}`);
      await t.swipeLeft();
      assert.equal(await count(page), `2 / ${n}`);
      await t.swipeLeft();
      assert.equal(await count(page), `3 / ${n}`);
      assert.deepEqual(await withSrc(), [1, 2, 3]);
      await page.locator("[data-pv-strip]").focus();
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction(() => document.querySelector("[data-pv-count]").textContent.startsWith("4 / "));
      await page.keyboard.press("Escape");
      await openPhoto(page, n - 1);
      assert.equal(await count(page), `${n} / ${n}`);
      assert.deepEqual(await withSrc(), [n - 2, n - 1]);
      await t.swipeLeft();
      assert.equal(await count(page), `${n} / ${n}`);
    }, p.many);
  });

  test("4: pinch between 1 and 4, zoomed a swipe moves the photo and never pages, another photo is 1 again; double tap 2 then 1", async () => {
    await withPage({}, async ({ page }) => {
      await portfolioTab(page);
      await openPhoto(page, 1);
      const t = await touch(page);
      await t.pinch(100, 200);
      near((await look(page)).zoom, 2, 0.1);
      for (let i = 0; i < 2; i++) await t.pinch(30, 300);
      near((await look(page)).zoom, 4);
      for (let i = 0; i < 3; i++) await t.swipeLeft();
      let s = await look(page);
      assert.equal(s.i, 1, "a zoomed photo does not page");
      near(s.strip, 1);
      assert.ok(s.left > 0, "the photo moved");
      assert.equal(s.page, 1, "the page's own zoom");
      assert.equal(await count(page), "2 / 3");
      for (let i = 0; i < 4; i++) await t.swipeRight();
      assert.equal(await isOpen(page), true, "at the zoomed photo's left edge");
      assert.equal((await look(page)).i, 1);
      // a swipe that STARTS at the left edge (the ones above may only have arrived there): again not the browser's Back
      await page.evaluate(() => (document.querySelector(".pv-slide.zoomed").scrollLeft = 0));
      await t.swipeRight();
      assert.equal(await isOpen(page), true, "a swipe from the zoomed photo's left edge");
      assert.equal((await look(page)).i, 1);
      for (let i = 0; i < 3; i++) await t.pinch(300, 30);
      near((await look(page)).zoom, 1);
      assert.equal((await look(page)).page, 1);

      await t.doubleTap();
      near((await look(page)).zoom, 2);
      await t.doubleTap();
      near((await look(page)).zoom, 1);

      await t.doubleTap();
      await page.locator("[data-pv-strip]").focus();
      await page.evaluate(() => {
        const strip = document.querySelector("[data-pv-strip]");
        strip.scrollTo({ left: strip.clientWidth * 2, behavior: "instant" });
      });
      await page.waitForFunction(() => document.querySelector("[data-pv-count]").textContent === "3 / 3");
      assert.equal(await page.locator(".pv-slide.zoomed").count(), 0, "the left photo is 1 again");
      await page.setViewportSize({ width: 800, height: 360 });
      await settled(page);
      assert.equal((await look(page)).i, 2, "rotation keeps the photo");
      assert.equal(await count(page), "3 / 3");
    });
  });

  test("5: viewer file held, double tap: one dialog, one history entry; close pressed twice: still on the page", async () => {
    await withPage({}, async ({ page, context }) => {
      let release;
      const gate = new Promise((r) => (release = r));
      await context.route(VIEWER_FILE, async (route) => {
        await gate;
        await route.continue();
      });
      await portfolioTab(page);
      const before = await page.evaluate(() => history.length);
      await shot(page, 1).click();
      await shot(page, 1).click();
      await shot(page, 2).click();
      release();
      await opened(page);
      await settled(page);
      assert.equal(await page.locator("dialog[data-pv]").count(), 1);
      assert.equal(await page.locator(".pv-slide").count(), 3);
      assert.equal(await page.evaluate(() => history.length), before + 1);
      assert.equal(await count(page), "2 / 3");
      await page.evaluate(() => {
        const b = document.querySelector("[data-pv-close]");
        b.click();
        b.click();
      });
      await settled(page);
      assert.equal(page.url(), URL_);
      assert.equal(await isOpen(page), false);
      assert.equal(await page.evaluate(() => history.state), null);
    });
  });

  test("5: viewer file blocked: the browser opens the photo as a file, and Back returns", async () => {
    const env = await bookPage(browser, "oksana-ab12", { hasTouch: true });
    try {
      const { page, context } = env;
      await context.route(VIEWER_FILE, (route) => route.abort("failed"));
      await portfolioTab(page);
      await shot(page, 1).click();
      await page.waitForURL("https://media.beautica.test/p2.jpg");
      await page.goBack();
      await page.waitForURL(URL_);
    } finally {
      await env.context.close();
    }
  });

  test("5: after a failed open (the photo opened as a file) the next tap tries the viewer again, without a reload", async () => {
    const env = await bookPage(browser, "oksana-ab12", { hasTouch: true });
    try {
      const { page, context } = env;
      // The styles fail, not the script: a browser may remember a failed import() for the life of the page.
      const VIEWER_STYLES = /\/_astro\/book-viewer\.[^/]+\.css$/;
      await context.route(VIEWER_STYLES, (route) => route.abort("failed"));
      // The guest stays on the page, as coming Back to a page the browser kept alive does: the link's own action is counted and stopped
      // (after the row's handler, so only a click the script let through as a link is seen).
      await page.evaluate(() => {
        window.__asFile = 0;
        document.addEventListener("click", (e) => {
          if (!e.target.closest("[data-prow] a") || e.defaultPrevented) return;
          window.__asFile++;
          e.preventDefault();
        });
      });
      const asFile = () => page.evaluate(() => window.__asFile);
      await portfolioTab(page);
      await shot(page, 1).click();
      await page.waitForFunction(() => window.__asFile === 1); // positive control: the link worked as a link
      await context.unroute(VIEWER_STYLES);
      await shot(page, 1).click();
      await opened(page);
      assert.equal(await count(page), "2 / 3");
      assert.equal(await asFile(), 1);
    } finally {
      await env.context.close();
    }
  });

  test("5: a viewer script that fails and is retried reuses the loaded stylesheet: one link", async () => {
    const env = await bookPage(browser, "oksana-ab12", { hasTouch: true });
    try {
      const { page, context } = env;
      await context.route(/\/_astro\/photo-viewer\.[^/]+\.js$/, (route) => route.abort("failed"));
      await page.evaluate(() => {
        window.__asFile = 0;
        document.addEventListener("click", (e) => {
          if (!e.target.closest("[data-prow] a") || e.defaultPrevented) return;
          window.__asFile++;
          e.preventDefault();
        });
      });
      await portfolioTab(page);
      for (const n of [1, 2, 3]) {
        await shot(page, 1).click();
        await page.waitForFunction((k) => window.__asFile === k, n);
      }
      assert.equal(await page.locator('link[rel=stylesheet][href*="book-viewer"]').count(), 1);
    } finally {
      await env.context.close();
    }
  });

  /** Holds every response for `pattern` until the returned function is called with "continue" or "abort". */
  const hold = async (context, pattern) => {
    let release;
    const gate = new Promise((r) => (release = r));
    await context.route(pattern, async (route) => ((await gate) === "abort" ? route.abort("failed") : route.continue()));
    return release;
  };

  test("5: a photo tapped while the booking script still loads: no step is pushed under the viewer; after closing, the book button works", async () => {
    await withPage({}, async ({ page, context }) => {
      const release = await hold(context, /\/_astro\/app\.[^/]+\.js$/);
      await portfolioTab(page);
      const requested = page.waitForRequest((r) => /\/_astro\/app\./.test(r.url()));
      await page.locator("#book-cta").click();
      await requested;
      await openPhoto(page, 1);
      release("continue");
      await page.waitForLoadState("networkidle");
      await settled(page);
      assert.deepEqual(await page.evaluate(() => history.state), { pv: 2 });
      assert.equal(await isOpen(page), true);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector("dialog[data-pv]").open);
      assert.equal(await page.locator("[data-screen=profile]").isVisible(), true);
      assert.equal(await page.evaluate(() => history.state), null);
      await page.click("#book-cta");
      await page.waitForSelector("[data-screen=services]:not([hidden])");
      await page.goBack();
      await page.waitForSelector("[data-screen=profile]:not([hidden])");
    });
  });

  test("5: viewer file fails after the guest moved on to booking: the page is not left", async () => {
    const env = await bookPage(browser, "oksana-ab12", { hasTouch: true });
    try {
      const { page, context } = env;
      const release = await hold(context, VIEWER_FILE);
      await portfolioTab(page);
      await shot(page, 1).click();
      await page.locator("#book-cta").click();
      await page.waitForSelector("[data-screen=services]:not([hidden])");
      release("abort");
      await page.waitForTimeout(800);
      assert.equal(page.url(), URL_);
      assert.equal(await page.locator("[data-screen=services]").isVisible(), true);
    } finally {
      await env.context.close();
    }
  });

  test("5: a browser without <dialog>: the element covers nothing and a tap opens the photo file", async () => {
    const env = await bookPage(browser, "oksana-ab12", { hasTouch: true });
    try {
      const { page, context } = env;
      // An unknown element has no UA rule that hides it, exactly as <dialog> in a browser that does not know it.
      await context.route(URL_, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace(/(<\/?)dialog\b/g, "$1x-dialog") });
      });
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
      assert.equal(await page.locator("x-dialog[data-pv]").count(), 1);
      assert.equal(await page.locator("x-dialog[data-pv]").isVisible(), false);
      await portfolioTab(page);
      await shot(page, 1).click();
      await page.waitForURL("https://media.beautica.test/p2.jpg");
    } finally {
      await env.context.close();
    }
  });

  for (const p of PAGES) test(`6: ${p.name}: Forward opens it again; a reload while open lands on the profile with no dialog, and a booking starts normally`, async () => {
    await withPage({}, async ({ page }) => {
      await p.tab(page);
      await openPhoto(page, 2);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !history.state?.pv);
      await page.goForward();
      await opened(page);
      assert.equal(await count(page), `3 / ${p.total}`);
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
      assert.equal(await isOpen(page), false);
      assert.equal(await page.evaluate(() => history.state), null);
      await page.click("#book-cta");
      await page.waitForSelector("[data-screen=services]:not([hidden])");
    }, p.slug);
  });

  for (const p of PAGES) test(`6: ${p.name}: without script each photo is visible and opens its own file`, async () => {
    await withPage({ js: false }, async ({ page }) => {
      if (p.name === "master") await page.locator(`[data-tab='${MASTER_TAB.portfolio}']`).click();
      const links = page.locator("[data-prow] a");
      assert.equal(await links.count(), p.total);
      for (const a of await links.all()) {
        assert.equal(await a.isVisible(), true);
        assert.equal(await a.getAttribute("href"), await a.locator("img").getAttribute("src"));
      }
      assert.equal(await dialog(page).isVisible(), false);
    }, p.slug);
  });

  test("7: salon: open and close a photo, then book from a service button; Back goes «Майстри» -> «Послуги», Forward and Back never reopen the viewer", async () => {
    await withPage({}, async ({ page }) => {
      await openPhoto(page, 1);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector("dialog[data-pv]").open);
      await page.getByRole("tab", { name: uk.book.salon.tabs.services, exact: true }).click();
      const button = page.locator("[data-book-service]").first();
      await button.click();
      await page.waitForSelector("[data-screen=masters]:not([hidden])");
      await page.goBack();
      await page.waitForSelector("[data-screen=profile]:not([hidden])");
      assert.equal(await isOpen(page), false);
      assert.equal(await button.evaluate((e) => e === document.activeElement), true);
      assert.equal(await page.evaluate(() => history.state), null);
      await page.goForward();
      await page.waitForSelector("[data-screen=masters]:not([hidden])");
      await page.goBack();
      await page.waitForSelector("[data-screen=profile]:not([hidden])");
      assert.equal(await isOpen(page), false);
    }, SALON);
  });

  test("7: with 089: viewer, close, book from a service row, choose a time, Back to the profile; then the viewer again and Back", async () => {
    await withPage({}, async ({ page }) => {
      await loadBooking(page);
      await portfolioTab(page);
      await openPhoto(page, 0);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector("dialog[data-pv]").open);
      await page.getByRole("tab", { name: copy.tabs.services, exact: true }).click();
      const row = page.locator(`[data-book-service="${SVC_ID.classic}"]`);
      await row.click();
      await page.waitForSelector("[data-screen=date]:not([hidden])");
      await page.click(`[data-day="${await pickableDay(page)}"]`);
      await page.click("#cta-date");
      await page.locator("#slots .slot").nth(2).click();
      for (const screen of ["date", "services", "profile"]) {
        await page.goBack();
        await page.waitForSelector(`[data-screen=${screen}]:not([hidden])`);
      }
      assert.equal(await row.evaluate((e) => e === document.activeElement), true, "focus is on the service row");

      await portfolioTab(page);
      await openPhoto(page, 1);
      await page.goBack();
      await page.waitForFunction(() => !document.querySelector("dialog[data-pv]").open);
      await settled(page);
      assert.equal(await page.locator("[data-screen=profile]").isVisible(), true);
      assert.equal((await snapshot(page)).focus, 1);
      assert.equal(page.url(), URL_);
    });
  });

  test("8: a short fade; none with reduced motion", async () => {
    for (const [reducedMotion, n] of [["no-preference", 1], ["reduce", 0]]) {
      await withPage({ reducedMotion }, async ({ page }) => {
        await portfolioTab(page);
        await shot(page, 0).click();
        await opened(page);
        assert.equal(await dialog(page).evaluate((d) => d.getAnimations().filter((a) => a.playState !== "finished" && a.effect.getTiming().duration > 1).length), n, reducedMotion);
      });
    }
  });

  test("9: zoom limits, and the point under the fingers stays", () => {
    assert.deepEqual([0.3, 1, 2.5, 9].map(clampZoom), [1, 1, 2.5, 4]);
    assert.equal(zoomScroll(0, 1, 2, 100), 100);
    assert.equal(zoomScroll(100, 2, 1, 100), 0);
    assert.equal(zoomScroll(50, 2, 3, 100, 80), 145);
  });
});
