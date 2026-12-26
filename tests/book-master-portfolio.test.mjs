// Phase 090: the master link page shows the photo row in its own tab «Портфоліо», second of four.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, open } from "./helpers/browser.mjs";
import { bookPage, MASTER_TAB, PNG } from "./helpers/book.mjs";
import { BASE, requireBase, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const copy = uk.book.master;
const ORDER = Object.keys(MASTER_TAB); // about, portfolio, services, reviews
const NAMES = ORDER.map((k) => copy.tabs[k]);
const PHOTO_ALTS = [1, 2, 3].map((n) => copy.photoAlt.replace("{n}", String(n)));
const panelOf = (page, key) => page.locator(`[data-panel='${MASTER_TAB[key]}']`);
const tab = (page, key) => page.getByRole("tab", { name: copy.tabs[key], exact: true });

async function withPage(slug, opts, fn) {
  const env = await bookPage(browser, slug, opts);
  try {
    await fn(env);
    assert.deepEqual(env.problems, []);
  } finally {
    await env.context.close();
  }
}

/** Layout of the tab bar as it is now: rects of the tabs and of the label TEXT (a Range, so an overflowing word is seen). */
const tabLayout = (page) =>
  page.evaluate(() => {
    const box = (r) => ({ left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY, width: r.width, height: r.height });
    const nav = document.querySelector("[data-tabs]");
    const scroller = nav.closest(".scroll");
    return {
      nav: box(nav.getBoundingClientRect()),
      overflow: Math.max(nav.scrollWidth - nav.clientWidth, scroller.scrollWidth - scroller.clientWidth, document.documentElement.scrollWidth - innerWidth),
      tabs: [...nav.querySelectorAll("[data-tab]")].map((a) => {
        const label = a.querySelector(".t-sub11");
        const range = document.createRange();
        range.selectNodeContents(label);
        return {
          name: label.textContent.trim(),
          box: box(a.getBoundingClientRect()),
          text: box(range.getBoundingClientRect()),
          lines: range.getClientRects().length,
          clipped: label.scrollWidth - label.clientWidth,
          fontSize: parseFloat(getComputedStyle(label).fontSize),
        };
      }),
    };
  });

function assertTabBar(layout, maxRows, where) {
  const EPS = 0.5;
  assert.deepEqual(layout.tabs.map((x) => x.name), NAMES, `${where}: tabs`);
  assert.ok(layout.overflow <= 0, `${where}: horizontal scroll of ${layout.overflow}px`);
  for (const x of layout.tabs) {
    assert.equal(x.lines, 1, `${where}: «${x.name}» breaks into ${x.lines} lines`);
    assert.ok(x.clipped <= 0 && x.text.left >= x.box.left - EPS && x.text.right <= x.box.right + EPS, `${where}: «${x.name}» is cut (${x.text.width}px of text in a ${x.box.width}px tab)`);
    assert.ok(x.box.width >= 48 - EPS && x.box.height >= 48 - EPS, `${where}: «${x.name}» target ${x.box.width}x${x.box.height}`);
    assert.ok(x.box.left >= layout.nav.left - EPS && x.box.right <= layout.nav.right + EPS, `${where}: «${x.name}» is outside the bar`);
  }
  layout.tabs.forEach((a, i) =>
    layout.tabs.slice(i + 1).forEach((b) => {
      for (const part of ["box", "text"]) {
        const apart = a[part].right <= b[part].left + EPS || b[part].right <= a[part].left + EPS || a[part].bottom <= b[part].top + EPS || b[part].bottom <= a[part].top + EPS;
        assert.ok(apart, `${where}: ${part} of «${a.name}» and «${b.name}» overlap`);
      }
    }),
  );
  const rows = new Set(layout.tabs.map((x) => Math.round(x.box.top))).size;
  assert.ok(rows <= maxRows, `${where}: ${rows} rows, at most ${maxRows}`);
}

const fontsReady = (page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((f) => f.family.includes("Comfortaa") && f.status === "loaded");
  });

describe("master page: the portfolio tab", () => {
  test("1: four tabs in order; the photo row is only in «Портфоліо», hidden on load, and a tap shows three loaded photos", async () => {
    await withPage("oksana-ab12", {}, async ({ page }) => {
      assert.deepEqual((await page.getByRole("tab").allInnerTexts()).map((s) => s.trim()), NAMES);
      assert.equal(await tab(page, "about").getAttribute("aria-selected"), "true");

      assert.equal(await page.locator("[data-prow]").count(), 1);
      assert.equal(await panelOf(page, "portfolio").locator("[data-prow]").count(), 1, "the row is in the portfolio panel");
      const photos = PHOTO_ALTS.map((alt) => page.locator(`img[alt="${alt}"]`));
      for (const p of photos) assert.equal(await p.count(), 1);
      assert.equal(await panelOf(page, "portfolio").locator("[data-prow] a > img").count(), 3);
      for (const p of photos) assert.equal(await p.isVisible(), false, "hidden on load");

      await tab(page, "portfolio").click();
      assert.equal(await tab(page, "portfolio").getAttribute("aria-selected"), "true");
      await page.waitForFunction(() => [...document.querySelectorAll("[data-prow] img")].every((i) => i.complete && i.naturalWidth > 0));
      for (const p of photos) assert.equal(await p.isVisible(), true);

      for (const other of ORDER.filter((k) => k !== "portfolio")) {
        await tab(page, other).click();
        assert.equal(await page.locator("[data-prow]").isVisible(), false, `the row is not shown under «${copy.tabs[other]}»`);
      }
    });
  });

  test("2: a master without photos has the tab, with the empty text and no row", async () => {
    await withPage("sparse-0001", {}, async ({ page }) => {
      assert.deepEqual((await page.getByRole("tab").allInnerTexts()).map((s) => s.trim()), NAMES);
      const note = page.getByText(copy.noPortfolio, { exact: true });
      assert.equal(await note.isVisible(), false);
      await tab(page, "portfolio").click();
      assert.equal(await note.isVisible(), true);
      assert.equal(await panelOf(page, "portfolio").getByText(copy.noPortfolio, { exact: true }).count(), 1);
      assert.equal(await page.locator("[data-prow], .pshot, dialog").count(), 0);
    });
  });

  for (const width of [320, 360, 768, 1280]) {
    test(`3: tab bar at ${width}px, every tab selected: nothing cut or overlapping, targets >= 48px, one row, no horizontal scroll`, async () => {
      await withPage("oksana-ab12", { width }, async ({ page }) => {
        assert.ok(await fontsReady(page), "measured with the real tab font");
        for (const key of ORDER) {
          await tab(page, key).click();
          assert.equal(await tab(page, key).getAttribute("aria-selected"), "true");
          assertTabBar(await tabLayout(page), 1, `${width}px «${copy.tabs[key]}»`);
        }
      });
    });
  }

  for (const width of [320, 360]) {
    test(`3: tab bar at ${width}px with text x1.3, every tab selected: nothing cut or overlapping, at most two rows`, async () => {
      await withPage("oksana-ab12", { width }, async ({ page }) => {
        assert.ok(await fontsReady(page), "measured with the real tab font");
        const normal = (await tabLayout(page)).tabs[0].fontSize;
        await page.evaluate((px) => document.documentElement.style.setProperty("--vt-fs-label", `${px}px`), normal * 1.3);
        for (const key of ORDER) {
          await tab(page, key).click();
          const layout = await tabLayout(page);
          for (const x of layout.tabs) assert.ok(Math.abs(x.fontSize - normal * 1.3) < 0.1, `the larger text applied (${x.fontSize}px)`);
          assertTabBar(layout, 2, `${width}px x1.3 «${copy.tabs[key]}»`);
        }
      });
    });
  }

  for (const width of [320, 360]) {
    test(`4: at ${width}px the tab bar does not move when the tabs script arrives`, async () => {
      const env = await open(browser, { width, height: 800 });
      try {
        const { context, page } = env;
        await context.route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
        let release;
        let seen;
        const gate = new Promise((r) => (release = r));
        const requested = new Promise((r) => (seen = r));
        await context.route(/\/_astro\/tabs\.[^/]+\.js$/, async (route) => {
          seen();
          await gate;
          await route.continue();
        });
        await page.goto(`${BASE}/book/oksana-ab12`, { waitUntil: "domcontentloaded" });
        await requested;
        assert.ok(await fontsReady(page), "measured with the real tab font");
        assert.equal(await page.locator("[data-tabs][role=tablist]").count(), 0, "the script is still held");
        const before = await tabLayout(page);
        release();
        await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
        const now = await tabLayout(page);
        assert.ok(Math.abs(now.nav.height - before.nav.height) <= 1, `bar height ${before.nav.height} -> ${now.nav.height}`);
        assert.equal(now.tabs.length, before.tabs.length);
        now.tabs.forEach((x, i) => {
          for (const side of ["left", "top", "width", "height"]) assert.ok(Math.abs(x.text[side] - before.tabs[i].text[side]) <= 1, `«${x.name}» ${side} ${before.tabs[i].text[side]} -> ${x.text[side]}`);
        });
        assert.deepEqual(env.problems, []);
      } finally {
        await env.context.close();
      }
    });
  }

  test("5: no visible heading in the panel repeats the tab's name; the photo row is named «Фото робіт»", async () => {
    for (const slug of ["oksana-ab12", "sparse-0001"]) {
      await withPage(slug, {}, async ({ page }) => {
        await tab(page, "portfolio").click();
        const headings = await panelOf(page, "portfolio")
          .locator("h1, h2, h3, h4, h5, h6")
          .evaluateAll((els) => els.map((h) => ({ text: h.textContent.trim(), w: h.getBoundingClientRect().width, h: h.getBoundingClientRect().height })));
        // sr-only is a 1x1 clipped box: the heading stays for the outline, but is not seen.
        assert.deepEqual(headings.map((h) => h.text), [copy.tabs.portfolio], `${slug}: one outline heading`);
        assert.ok(headings.every((h) => h.w <= 2 && h.h <= 2), `${slug}: a visible heading repeats the tab: ${JSON.stringify(headings)}`);
        if (slug === "oksana-ab12") {
          const rail = page.getByRole("region", { name: copy.portfolioRail, exact: true });
          assert.equal(await rail.count(), 1);
          assert.equal(await rail.locator("img").count(), 3);
        }
      });
    }
  });

  test("6: without script the four sections follow each other in tab order; #panel-1 holds the photos", async () => {
    await withPage("oksana-ab12", { js: false }, async ({ page }) => {
      const sections = await page.locator("[data-panel]").evaluateAll((els) =>
        els.map((e) => ({ id: e.id, heading: e.querySelector("h2").textContent.trim(), top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom })),
      );
      assert.deepEqual(sections.map((s) => s.id), ["panel-0", "panel-1", "panel-2", "panel-3"]);
      assert.deepEqual(sections.map((s) => s.heading), [copy.aboutLabel, copy.tabs.portfolio, copy.servicesLabel, copy.reviewsLabel]);
      sections.forEach((s, i) => {
        assert.ok(s.bottom > s.top, `${s.id} is shown`);
        if (i) assert.ok(s.top >= sections[i - 1].bottom - 0.5, `${s.id} follows ${sections[i - 1].id}`);
      });
      for (const alt of PHOTO_ALTS) {
        assert.equal(await page.locator(`#panel-1 img[alt="${alt}"]`).isVisible(), true, alt);
        assert.equal(await page.locator(`img[alt="${alt}"]`).count(), 1, `${alt}: only there`);
      }
    });
  });
});
