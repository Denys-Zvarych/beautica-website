// Phase 091: the master link page's photo row (three per view, as PortfolioRail) and the clean corners of both photo rows.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { launch, open } from "./helpers/browser.mjs";
import { bookPage, MASTER_TAB, PNG } from "./helpers/book.mjs";
import { requireBase, BASE, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const PANEL = `[data-panel='${MASTER_TAB.portfolio}']`;
const SCALE = 3;

async function withPage(slug, opts, fn) {
  const env = await bookPage(browser, slug, opts);
  try {
    await fn(env);
    assert.deepEqual(env.problems, []);
  } finally {
    await env.context.close();
  }
}

/** One opaque, one-colour photo for every media request (registered after bookPage's route: the latest wins). */
async function plainPhotos(context) {
  const body = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#2a6f97" } }).png().toBuffer();
  await context.route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body }));
}

async function pixels(page) {
  const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (x, y) => {
    const i = (Math.floor(y * SCALE) * info.width + Math.floor(x * SCALE)) * info.channels;
    return [data[i], data[i + 1], data[i + 2]];
  };
}

/** Sample points around the four corners of a photo box, relative to it: one in the cut-off part, one just outside each of the two sides. */
function cornerPoints(box) {
  const out = [];
  for (const [cx, sx, h] of [[0, 1, "left"], [box.width, -1, "right"]]) {
    for (const [cy, sy, v] of [[0, 1, "top"], [box.height, -1, "bottom"]]) {
      out.push([`${v} ${h}, cut-off part`, cx + sx * 1, cy + sy * 1]);
      out.push([`${v} ${h}, outside the side`, cx - sx * 1.5, cy + sy * 1]);
      out.push([`${v} ${h}, outside the edge`, cx + sx * 1, cy - sy * 1.5]);
    }
  }
  return out;
}

const boxesOf = (imgs) => imgs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
const rowTo = (imgs, end) =>
  imgs.first().evaluate((img, toEnd) => {
    const row = img.closest("section");
    row.scrollIntoView({ block: "center" });
    row.scrollLeft = toEnd ? row.scrollWidth : 0;
  }, end);
const loaded = (page, selector) => page.waitForFunction((s) => [...document.querySelectorAll(s)].every((i) => i.complete && i.naturalWidth > 0), selector);
const showPortfolio = async (page) => {
  await page.getByRole("tab", { name: uk.book.master.tabs.portfolio, exact: true }).click();
  await page.waitForTimeout(500); // the panel's fade
};

describe("photo rows: no corner of another colour", () => {
  test("1: master, first and last photo (row at the start / at the end): every corner is the page colour", async () => {
    await withPage("rail-8888", { deviceScaleFactor: SCALE }, async ({ page, context }) => {
      await plainPhotos(context);
      await showPortfolio(page);
      const imgs = page.locator(`${PANEL} img`);
      const bg = (await page.evaluate(() => getComputedStyle(document.querySelector("[data-book-root]") ?? document.body).backgroundColor)).match(/\d+/g).slice(0, 3).map(Number);
      const wrong = [];
      for (const [end, i] of [[false, 0], [true, 11]]) {
        await rowTo(imgs, end);
        // The lazy photos near the new scroll position.
        await page.waitForFunction(([s, n]) => document.querySelectorAll(s)[n].naturalWidth > 0, [`${PANEL} img`, i]);
        await page.waitForTimeout(100);
        const at = await pixels(page);
        const box = (await boxesOf(imgs))[i];
        for (const [name, dx, dy] of cornerPoints(box)) {
          const got = at(box.x + dx, box.y + dy);
          if (got.some((c, k) => c !== bg[k])) wrong.push(`photo ${i + 1} ${name}: ${got} != ${bg}`);
        }
      }
      assert.deepEqual(wrong, []);
    });
  });

  test("1: salon, first and last photo: every corner equals the same point of the second photo (±4)", async () => {
    await withPage(null, { path: "/book/s/lavanda-1111", deviceScaleFactor: SCALE }, async ({ page, context }) => {
      await plainPhotos(context);
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
      const imgs = page.locator(".rail img");
      const wrong = [];
      for (const [end, i] of [[false, 0], [true, 3]]) {
        await rowTo(imgs, end);
        await loaded(page, ".rail img");
        await page.waitForTimeout(100);
        const at = await pixels(page);
        const boxes = await boxesOf(imgs);
        for (const [name, dx, dy] of cornerPoints(boxes[i])) {
          const got = at(boxes[i].x + dx, boxes[i].y + dy);
          const ref = at(boxes[1].x + dx, boxes[1].y + dy);
          if (got.some((c, k) => Math.abs(c - ref[k]) > 4)) wrong.push(`photo ${i + 1} ${name}: ${got} != second ${ref}`);
        }
      }
      assert.deepEqual(wrong, []);
    });
  });
});

const WIDTHS = [320, 360, 768, 1280];
// The salon row as it was before phase 091: 72 px squares, 16 apart, the first at the content edge.
const SALON_TODAY = [0, 88, 176, 264].map((x) => [x, 72, 72]);

describe("master photo row: size and loading", () => {
  for (const width of WIDTHS) {
    test(`2: at ${width}px three whole photos fill the content width (gap 4, radius 12) and the row reaches the column's edges`, async () => {
      await withPage("rail-8888", { width }, async ({ page }) => {
        await showPortfolio(page);
        const row = await page.evaluate((sel) => {
          const row = document.querySelector("[data-prow]");
          const column = row.closest(".scroll").getBoundingClientRect();
          return {
            column: column.toJSON(),
            row: row.getBoundingClientRect().toJSON(),
            shots: [...document.querySelectorAll(sel)].map((a) => ({ box: a.getBoundingClientRect().toJSON(), radius: getComputedStyle(a).borderTopLeftRadius, img: a.firstElementChild.getBoundingClientRect().toJSON() })),
            overflow: document.documentElement.scrollWidth - innerWidth,
          };
        }, `${PANEL} a`);
        assert.equal(row.shots.length, 12);
        const side = (row.column.width - 56) / 3;
        for (const s of row.shots) {
          for (const v of [s.box.width, s.box.height, s.img.width, s.img.height]) assert.ok(Math.abs(v - side) <= 0.5, `${v} != ${side}`);
          assert.equal(s.radius, "12px");
        }
        const [a, b, c, d] = row.shots.map((s) => s.box);
        assert.ok(Math.abs(a.left - row.column.left - 24) <= 0.5, "first at the gutter");
        assert.ok(Math.abs(c.right - (row.column.right - 24)) <= 0.5, "third ends at the other gutter");
        assert.ok(d.left >= row.column.right - 24, "the fourth is beyond the content");
        for (const [x, y] of [[a, b], [b, c]]) assert.ok(Math.abs(y.left - x.right - 4) <= 0.5, "gap 4");
        assert.ok(Math.abs(row.row.left - row.column.left) <= 0.5 && Math.abs(row.row.right - row.column.right) <= 0.5, "full column");
        assert.ok(row.overflow <= 0, `page scrolls sideways by ${row.overflow}px`);
      });
    });
  }

  test("2: a photo's focus ring is visible inside the photo", async () => {
    await withPage("oksana-ab12", {}, async ({ page }) => {
      await page.getByRole("tab", { name: uk.book.master.tabs.portfolio, exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      const ring = await page.evaluate(() => [document.activeElement.className, getComputedStyle(document.activeElement, "::after").boxShadow]);
      assert.equal(ring[0], "pshot");
      assert.match(ring[1], /inset/);
    });
  });

  test("3: before the tabs script no photo is visible; if it never comes, a tap on the tab shows them", async () => {
    for (const mode of ["held", "blocked"]) {
      const env = await open(browser, {});
      try {
        const { context, page } = env;
        await context.route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
        let release;
        const gate = new Promise((r) => (release = r));
        await context.route(/\/_astro\/tabs\.[^/]+\.js$/, async (route) => {
          if (mode === "blocked") return route.abort("failed");
          await gate;
          await route.continue();
        });
        await page.goto(`${BASE}/book/oksana-ab12`, { waitUntil: "domcontentloaded" });
        const imgs = page.locator(`${PANEL} img`);
        assert.equal(await imgs.count(), 3);
        for (const img of await imgs.all()) assert.equal(await img.isVisible(), false, mode);
        if (mode === "held") {
          release();
          await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
        } else {
          await page.locator(`[data-tab='${MASTER_TAB.portfolio}']`).click();
          for (const img of await imgs.all()) assert.equal(await img.isVisible(), true, "shown by :target");
        }
      } finally {
        await env.context.close();
      }
    }
  });

  test("4: without script the photos are visible and each links to its own file", async () => {
    await withPage("oksana-ab12", { js: false }, async ({ page }) => {
      const links = page.locator(`${PANEL} a`);
      assert.equal(await links.count(), 3);
      for (const a of await links.all()) {
        assert.equal(await a.isVisible(), true);
        assert.equal(await a.getAttribute("href"), await a.locator("img").getAttribute("src"));
        assert.equal(await a.getAttribute("referrerpolicy"), "no-referrer");
      }
      assert.equal(await page.locator("dialog[data-pv]").isVisible(), false);
    });
  });

  for (const width of WIDTHS) {
    test(`5: salon at ${width}px: photos where and as large as before, no link, no viewer`, async () => {
      await withPage(null, { path: "/book/s/lavanda-1111", width }, async ({ page }) => {
        const got = await page.locator(".rail .ptile").evaluateAll((els) => {
          const left = els[0].closest(".rail").parentElement.getBoundingClientRect().left;
          return els.map((e) => e.getBoundingClientRect()).map((r) => [r.left - left, r.width, r.height]);
        });
        assert.deepEqual(got, SALON_TODAY);
        assert.equal(await page.locator(".rail a, .rail [tabindex], dialog[data-pv], [data-prow]").count(), 0);
      });
    });
  }
});

/** The salon's tab bar as it is now: every tab's box and whether its label is cut. */
const salonTabs = (page) =>
  page.evaluate(() => {
    const nav = document.querySelector("[data-tabs]");
    const scroller = nav.closest(".scroll") ?? nav.parentElement;
    return {
      overflow: Math.max(nav.scrollWidth - nav.clientWidth, scroller.scrollWidth - scroller.clientWidth, document.documentElement.scrollWidth - innerWidth),
      tabs: [...nav.querySelectorAll("[data-tab]")].map((a) => {
        const label = a.querySelector(".t-sub11");
        const box = a.getBoundingClientRect().toJSON();
        return { name: label.textContent.trim(), cut: label.scrollWidth - label.clientWidth, width: box.width, height: box.height, top: Math.round(box.top) };
      }),
    };
  });

describe("salon tab bar", () => {
  for (const [width, scale] of [[320, 1], [360, 1], [320, 1.3]]) {
    test(`6: at ${width}px, text x${scale}, each tab selected: no label cut, targets >= 48px, no sideways scroll`, async () => {
      await withPage(null, { path: "/book/s/lavanda-1111", width }, async ({ page }) => {
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        if (scale !== 1) await page.evaluate((k) => document.documentElement.style.setProperty("--vt-fs-label", `${parseFloat(getComputedStyle(document.querySelector("[data-tab] .t-sub11")).fontSize) * k}px`), scale);
        for (const name of Object.values(uk.book.salon.tabs)) {
          await page.getByRole("tab", { name, exact: true }).click();
          const { overflow, tabs } = await salonTabs(page);
          const where = `«${name}» selected: ${JSON.stringify(tabs)}`;
          assert.equal(tabs.length, 4);
          assert.ok(overflow <= 0, `sideways scroll ${overflow}px, ${where}`);
          for (const t of tabs) assert.ok(t.cut <= 0 && t.width >= 47.5 && t.height >= 47.5, where);
          assert.ok(new Set(tabs.map((t) => t.top)).size <= (scale === 1 ? 1 : 2), where);
          if (width === 360) assert.ok(Math.max(...tabs.map((t) => t.width)) - Math.min(...tabs.map((t) => t.width)) <= 0.5, where);
        }
      });
    });
  }
});
