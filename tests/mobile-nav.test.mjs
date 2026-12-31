// Phase 076 (WEB-85/86, W076) phone layer in Chromium on localhost: burger menu flow, no-JS fallback, landscape sheet, footer B geometry,
// handshake A, overflow at 320/360/414, axe with the menu open, text-wrap scoping. Copy comes from uk.json. Waits are on conditions only.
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
const MENU_ROUTES = ["/", "/dlia-kliientiv", "/porady"];
const INFO_ROUTES = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", GUIDE, "/privacy"];
const FOOTER_ROUTES = [...INFO_ROUTES, "/terms", "/support", "/delete-account"];

async function withPage(opts, fn) {
  const { context, page, problems } = await open(browser, opts);
  try {
    await fn(page);
    assert.deepEqual(problems, [], "console/page errors");
  } finally {
    await context.close();
  }
}

/** No two boxes share area (rows may tile edge to edge). */
const assertNoOverlap = (boxes, path) => boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) =>
  assert.ok(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5, `${path}: «${a.text}» and «${b.text}» overlap`)));
const burger = (page) => page.locator("header.site-header summary.burger");
const rows = (page) => page.locator("details.menu .menu-sheet a[href]");

/** Open the menu with a real click and wait until the script has finished its toggle handling (aria-expanded + focus in the sheet). */
async function openMenu(page) {
  await burger(page).waitFor();
  // The toggle handler is a bundled module: wait for it to have run (it sets aria-expanded="false" on load) before the click.
  await page.waitForFunction(() => document.querySelector("summary.burger")?.getAttribute("aria-expanded") === "false");
  await burger(page).click();
  await page.waitForFunction(() => document.querySelector("summary.burger").getAttribute("aria-expanded") === "true");
}
const activeInSheet = (page) => page.evaluate(() => !!document.activeElement?.closest("details.menu .menu-sheet"));
const activeIsBurger = (page) => page.evaluate(() => document.activeElement === document.querySelector("summary.burger"));
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)).then(() => true));

describe("burger menu @360 (WEB-85, W076)", () => {
  for (const path of MENU_ROUTES) {
    test(`${path}: a click opens the sheet, aria-expanded is true and focus moves to the first row`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        assert.equal(await page.locator("details.menu").evaluate((d) => d.open), true);
        assert.equal(await activeInSheet(page), true, "focus is not in the sheet");
        assert.equal(await page.evaluate(() => document.activeElement === document.querySelector(".menu-sheet a[href]")), true, "focus is not on the first row");
      });
    });

    test(`${path}: Tab and Shift+Tab never leave burger + sheet; Tab from the last row goes to the burger, Shift+Tab from the burger to the last row`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        const n = await rows(page).count();
        const inside = () => page.evaluate(() => !!document.activeElement?.closest("details.menu"));
        for (let i = 0; i < n + 3; i++) {
          await page.keyboard.press("Tab");
          assert.equal(await inside(), true, `Tab #${i + 1} left the menu`);
        }
        for (let i = 0; i < n + 3; i++) {
          await page.keyboard.press("Shift+Tab");
          assert.equal(await inside(), true, `Shift+Tab #${i + 1} left the menu`);
        }
        await rows(page).nth(n - 1).focus();
        await page.keyboard.press("Tab");
        assert.equal(await activeIsBurger(page), true, "Tab from the last row did not wrap to the burger");
        await page.keyboard.press("Shift+Tab");
        assert.equal(await page.evaluate(() => document.activeElement === [...document.querySelectorAll(".menu-sheet a[href]")].at(-1)), true, "Shift+Tab from the burger did not wrap to the last row");
      });
    });

    test(`${path}: Esc closes the sheet, focus returns to the burger, nothing stays inert`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => document.querySelector("summary.burger").getAttribute("aria-expanded") === "false");
        assert.equal(await page.locator("details.menu").evaluate((d) => d.open), false);
        assert.equal(await activeIsBurger(page), true, "focus did not return to the burger");
        assert.equal(await page.locator("[inert]").count(), 0, "an element stayed inert");
      });
    });

    test(`${path}: a tap on the scrim closes the sheet and returns focus to the burger`, async () => {
      await withPage({ width: 360, height: 800 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        await settled(page);
        const sheet = await page.locator(".menu-sheet").boundingBox();
        assert.ok(sheet.y + sheet.height < 790, `the sheet fills the screen, no scrim to tap: ${JSON.stringify(sheet)}`);
        await page.mouse.click(180, 795);
        await page.waitForFunction(() => document.querySelector("summary.burger").getAttribute("aria-expanded") === "false");
        assert.equal(await activeIsBurger(page), true);
      });
    });

    test(`${path}: the current row carries aria-current, every row and the burger are >= 48x48, group labels are not focusable`, async () => {
      await withPage({ width: 360 }, async (page) => {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        await settled(page);
        const cur = page.locator('.menu-sheet a[aria-current="page"]');
        assert.equal(await cur.count(), 1, "exactly one current row");
        assert.equal(await cur.getAttribute("href"), path);
        assert.equal((await page.locator('.menu-sheet a[href="/support"]').textContent()).trim(), uk.footer.supportShort, "the support row label");
        const boxes = await rows(page).evaluateAll((as) => as.map((a) => { const r = a.getBoundingClientRect(); return { href: a.getAttribute("href"), w: r.width, h: r.height }; }));
        assert.equal(boxes.length, 7, "4 section rows + 2 help rows + the store button");
        for (const b of boxes) assert.ok(Math.round(b.w) >= 48 && Math.round(b.h) >= 48, `row ${b.href} is ${b.w}x${b.h}`);
        const bb = await burger(page).boundingBox();
        assert.ok(Math.round(bb.width) >= 48 && Math.round(bb.height) >= 48, `burger ${bb.width}x${bb.height}`);
        const heads = await page.locator(".menu-sheet h2.grp-h").evaluateAll((hs) => hs.map((h) => ({ text: h.textContent.trim(), attr: h.hasAttribute("tabindex"), tabIndex: h.tabIndex })));
        assert.deepEqual(heads.map((h) => h.text), [uk.footer.groupPages, uk.footer.groupHelp]);
        for (const h of heads) assert.ok(!h.attr && h.tabIndex < 0, `group label «${h.text}» is focusable`);
      });
    });
  }

  test("/: tapping «Клієнтам» navigates to /dlia-kliientiv, the menu there is closed and that row is current when reopened", async () => {
    await withPage({ width: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await settled(page);
      await page.locator('.menu-sheet a[href="/dlia-kliientiv"]').click();
      await page.waitForURL(BASE + "/dlia-kliientiv");
      await burger(page).waitFor();
      assert.equal(await page.locator("details.menu").evaluate((d) => d.open), false, "the menu is open after navigation");
      assert.equal(await page.locator("[inert]").count(), 0);
      await openMenu(page);
      assert.equal(await page.locator('.menu-sheet a[aria-current="page"]').getAttribute("href"), "/dlia-kliientiv");
    });
  });

  test("/: resizing to 768 closes the open menu, hides the burger and shows the tab track", async () => {
    await withPage({ width: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await page.setViewportSize({ width: 768, height: 800 });
      await page.waitForFunction(() => !document.querySelector("details.menu").open);
      await burger(page).waitFor({ state: "hidden" });
      await page.locator("header.site-header .seg").waitFor({ state: "visible" });
      assert.equal(await page.locator("[inert]").count(), 0, "an element stayed inert after the resize");
    });
  });
});

describe("anchor offset (W102 D1)", () => {
  // One pinned strip of 65 px at every width; anchors land 8 px below it. Exact on purpose: the old 57 px strip below 768 px gives 65 px.
  for (const width of [360, 767, 768, 1280]) {
    test(`@${width}: <html> scroll-padding-top is 73 px`, async () => {
      await withPage({ width }, async (page) => {
        await page.goto(BASE + "/privacy", { waitUntil: "domcontentloaded" });
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop), "73px");
      });
    });
  }
});

describe("burger menu without JS (details fallback)", () => {
  test("/: the summary opens and closes the sheet, the 6 rows and the store button are present, nothing is inert", async () => {
    await withPage({ width: 360, javaScriptEnabled: false }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await burger(page).click();
      await page.waitForFunction(() => document.querySelector("details.menu").open);
      await page.locator(".menu-sheet").waitFor({ state: "visible" });
      const hrefs = await rows(page).evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      assert.deepEqual(hrefs.slice(0, 6), ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account"]);
      assert.ok(hrefs.length >= 7, "the store button is missing from the sheet");
      assert.equal(await page.locator('.menu-sheet [data-placement="menu"]').count(), 1);
      assert.equal(await page.locator("[inert]").count(), 0);
      await burger(page).click();
      await page.waitForFunction(() => !document.querySelector("details.menu").open);
    });
  });
});

describe("burger sheet in landscape 740x360", () => {
  test("/: the sheet scrolls inside itself and the store button can be reached; the page does not scroll sideways", async () => {
    await withPage({ width: 740, height: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await settled(page);
      const sheet = await page.locator(".menu-sheet").evaluate((el) => ({ oy: getComputedStyle(el).overflowY, sh: el.scrollHeight, ch: el.clientHeight }));
      assert.equal(sheet.oy, "auto");
      assert.ok(sheet.sh > sheet.ch, `the sheet fits without scrolling, nothing to test (${sheet.sh} <= ${sheet.ch})`);
      const store = page.locator('.menu-sheet [data-placement="menu"]');
      await store.scrollIntoViewIfNeeded();
      const b = await store.boundingBox();
      const s = await page.locator(".menu-sheet").boundingBox();
      assert.ok(b.y >= s.y - 1 && b.y + b.height <= s.y + s.height + 1 && b.y + b.height <= 360, `store button not reachable inside the sheet: ${JSON.stringify({ b, s })}`);
      assert.ok(Math.round(b.height) >= 48, `store button ${b.height}px tall`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "horizontal page scroll");
    });
  });
});

describe("footer on every info page: short below 768 px, card from 768 px (WEB-86, W076, W103)", () => {
  const ROUTES = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"];
  const LABELS = [uk.footer.home, uk.footer.forClients, uk.footer.forMasters, uk.footer.guides, uk.footer.supportShort, uk.footer.deleteAccount, uk.footer.privacyShort, uk.footer.termsShort];
  const CURRENT = { "/": "/", "/dlia-kliientiv": "/dlia-kliientiv", "/dlia-maistriv": "/dlia-maistriv", "/porady": "/porady", [GUIDE]: "/porady" };

  test(`@360 every page keeps the 8 routes + mailto with i18n labels and aria-current in the HTML, but shows only the legal links and e-mail: >= 48 px, no overlap, no logo, 109 px (${FOOTER_ROUTES.length} pages)`, async () => {
    await withPage({ width: 360 }, async (page) => {
      for (const path of FOOTER_ROUTES) {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        const f = await page.locator("footer.site-footer").evaluate((foot) => {
          const box = (el) => { const r = el.getBoundingClientRect(); return { shown: el.getClientRects().length > 0, left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }; };
          const lists = [...foot.querySelectorAll(".ft-nav ul")].map((ul) => [...ul.querySelectorAll("a")].map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim(), current: a.getAttribute("aria-current"), ...box(a) })));
          const mail = [...foot.querySelectorAll('a[href^="mailto:"]')].map((a) => ({ href: a.getAttribute("href"), text: a.textContent.trim(), ...box(a) }));
          const tile = foot.querySelector(".brand .tile");
          const hTile = document.querySelector("header.site-header .brand .tile");
          return { lists, mail, tileClasses: tile ? [...tile.classList] : null, hdrClasses: hTile ? [...hTile.classList] : null, logoShown: foot.querySelector(".brand").getClientRects().length > 0, height: foot.getBoundingClientRect().height };
        });
        assert.equal(f.lists.length, 2, `${path}: two lists`);
        const all = f.lists.flat();
        assert.deepEqual(all.map((l) => l.href), ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"], `${path}: routes in order`);
        assert.deepEqual(all.map((l) => l.text), LABELS, `${path}: labels come from uk.json`);
        assert.deepEqual(f.mail.map((m) => [m.href, m.text]), [[`mailto:${uk.site.supportEmail}`, uk.site.supportEmail]], `${path}: the mailto`);
        assert.deepEqual(all.filter((l) => l.current).map((l) => l.href), CURRENT[path] ? [CURRENT[path]] : [], `${path}: aria-current`);
        const shown = [...all, ...f.mail].filter((l) => l.shown);
        assert.deepEqual(shown.map((l) => l.href), ["/privacy", "/terms", `mailto:${uk.site.supportEmail}`], `${path}: visible links`);
        for (const l of shown) assert.ok(Math.round(l.h) >= 48 && Math.round(l.w) >= 48, `${path}: «${l.text}» box ${l.w}x${l.h}`);
        assertNoOverlap(shown, path);
        assert.equal(f.logoShown, false, `${path}: the footer logo is visible`);
        assert.ok(Math.abs(f.height - 109) <= 1, `${path}: footer height ${f.height}`);
        assert.ok(f.tileClasses?.includes("tile") && f.tileClasses.includes("header"), `${path}: footer logo is not the header tile (${f.tileClasses})`);
        assert.deepEqual(f.tileClasses.filter((c) => c !== "eager"), f.hdrClasses.filter((c) => c !== "eager"), `${path}: footer tile classes differ from the header's`);
      }
    });
  });

  for (const [width, short] of [[767, true], [768, false]])
    test(`@${width} ${short ? "still the short footer" : "the card with the logo and all eight links"}`, async () => {
      await withPage({ width }, async (page) => {
        for (const path of ROUTES) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          const f = await page.locator("footer.site-footer").evaluate((foot) => ({
            links: [...foot.querySelectorAll(".ft-nav a")].filter((a) => a.getClientRects().length).map((a) => a.getAttribute("href")),
            logo: foot.querySelector(".brand").getClientRects().length > 0,
            shadow: getComputedStyle(foot.querySelector(".ft-face")).boxShadow,
          }));
          assert.deepEqual(f.links, short ? ["/privacy", "/terms"] : ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"], `${path}: visible links`);
          assert.equal(f.logo, !short, `${path}: logo`);
          assert.equal(f.shadow === "none", short, `${path}: card shadow ${f.shadow}`);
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
  // Pages without a burger (404, the SSR booking link page) are checked closed only; the others closed and open.
  const NO_MENU = ["/404", "/book/oksana-ab12"];
  const sizes = [{ width: 320 }, { width: 360 }, { width: 414 }, { width: 740, height: 360 }];
  for (const size of sizes) {
    test(`@${size.width}x${size.height ?? "default"}: ${INFO_ROUTES.length} menu routes closed and open + ${NO_MENU.length} routes without a menu: scrollWidth <= innerWidth`, async () => {
      await withPage(size, async (page) => {
        // the /book fixture shows the master's photo from the mock media origin: answer it locally (a 1x1 PNG) so the page renders with no console error
        await page.context().route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=", "base64") }));
        const over = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: window.innerWidth }));
        for (const path of INFO_ROUTES) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.waitForLoadState("load");
          let m = await over();
          assert.ok(m.sw <= m.vw, `${path} closed: ${m.sw} > ${m.vw}`);
          await openMenu(page);
          await settled(page);
          m = await over();
          assert.ok(m.sw <= m.vw, `${path} open: ${m.sw} > ${m.vw}`);
          const sheet = await page.locator(".menu-sheet").boundingBox();
          assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= size.width + 0.5, `${path}: the sheet leaves the viewport ${JSON.stringify(sheet)}`);
          if (size.height) {
            // landscape: the open sheet scrolls inside itself and its last element can be reached
            const last = page.locator(".menu-sheet a[href]").last();
            await last.scrollIntoViewIfNeeded();
            const b = await last.boundingBox();
            assert.ok(b.y >= 0 && b.y + b.height <= size.height + 0.5, `${path}: the last sheet element is out of reach ${JSON.stringify(b)}`);
          }
        }
        for (const path of NO_MENU) {
          await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
          await page.waitForLoadState("load");
          const m = await over();
          assert.ok(m.sw <= m.vw, `${path}: ${m.sw} > ${m.vw}`);
        }
      });
    });
  }
});

describe("axe with the menu open", () => {
  test("/ @360x360: no violations (WCAG 2 A/AA + best-practice)", async () => {
    await withPage({ width: 360, height: 360 }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await settled(page); // axe reads the live colours: wait for the fade to finish
      await page.evaluate(AXE);
      const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
      assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`), []);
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
  test("the SSR booking link pages cover the viewport (sticky bottom card) without html.edge (mock backend fixtures)", async () => {
    for (const path of ["/book/oksana-ab12", "/book/s/lavanda-1111"]) {
      const html = await (await fetch(BASE + path)).text();
      assert.match((await viewport(path)) ?? "", /viewport-fit=cover/, path);
      assert.ok(!/<html[^>]*class="[^"]*\bedge\b/.test(html), `${path}: html.edge`);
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

describe("reduced motion (check 13)", () => {
  const durations = (page) =>
    page.evaluate(() => {
      const d = (sel) => {
        const cs = getComputedStyle(document.querySelector(sel));
        return { anim: cs.animationDuration, trans: cs.transitionDuration };
      };
      return {
        sheet: d("details.menu .menu-sheet"),
        scrim: d("details.menu .menu-scrim"),
        burger: d("summary.burger"),
        lines: d("summary.burger .burger-lines i"),
        row: d("details.menu .menu-sheet .ln"),
        cta: d("details.menu .menu-sheet .menu-dl .cta"),
      };
    });
  const zero = (v) => v.split(",").every((x) => parseFloat(x) === 0);
  test("/ @360 with prefers-reduced-motion: reduce the sheet, scrim, burger, rows and store CTA compute 0s animation and transition", async () => {
    await withPage({ width: 360, reducedMotion: "reduce" }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      const d = await durations(page);
      for (const [k, v] of Object.entries(d)) assert.ok(zero(v.anim) && zero(v.trans), `${k}: ${JSON.stringify(v)}`);
    });
  });
  test("/ @360 the same elements DO animate without the preference (the check above can fail)", async () => {
    await withPage({ width: 360, reducedMotion: "no-preference" }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      const d = await durations(page);
      assert.ok(!zero(d.sheet.anim) && !zero(d.scrim.anim), "sheet and scrim fade");
      assert.ok(!zero(d.row.trans) && !zero(d.lines.trans), "rows and burger lines transition");
    });
  });
});

describe("pressed menu row under reduced motion (W076 menu.css .ln:active)", () => {
  const pressed = async (reducedMotion) => {
    let out;
    await withPage({ width: 360, reducedMotion }, async (page) => {
      await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
      await openMenu(page);
      await settled(page);
      const row = page.locator("details.menu .menu-sheet .ln:not([aria-current])").first();
      const box = await row.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await row.evaluate((el) => new Promise((ok) => (el.matches(":active") ? ok() : addEventListener("pointerdown", ok, { once: true }))));
      // reduce: the value is final at once (0s transition); no-preference: wait for the scale to finish (a mid-transition matrix(0.99..) is not the end state)
      if (reducedMotion === "no-preference") await page.waitForFunction((el) => getComputedStyle(el).transform === "matrix(0.98, 0, 0, 0.98, 0, 0)", await row.elementHandle());
      out = await row.evaluate((el) => getComputedStyle(el).transform);
      await page.mouse.up({ button: "left" }).catch(() => {});
    });
    return out;
  };
  test("reduce: a pressed .ln keeps transform none", async () => assert.equal(await pressed("reduce"), "none"));
  test("no-preference: the same press scales the row (the check above can fail)", async () => assert.match(await pressed("no-preference"), /^matrix\(0\.98, 0, 0, 0\.98/));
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

describe("menu markup and moved CSS (check 14)", () => {
  // Inline <script> / on*= on every built page is already guarded by static-build.test.mjs (« CSP-safe markup »); here: the menu itself.
  const DIST = join(ROOT, "dist", "client");
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".html") ? [join(dir, e.name)] : []));
  const pages = walk(DIST).filter((f) => !f.includes("book-steps"));
  const hasMenu = (html) => /<details[^>]*class="[^"]*\bmenu\b/.test(html);
  test("every built page that renders the burger menu inlines menu.css after the content; pages without a menu render no <details> menu", () => {
    const withMenu = [];
    for (const f of pages) {
      const html = readFileSync(f, "utf8");
      const css = html.lastIndexOf(".menu-scrim{position:fixed");
      if (hasMenu(html)) {
        withMenu.push(f);
        assert.ok(css > html.indexOf("<main") && css > -1, `${f}: menu.css missing or inlined before <main>`);
      } else assert.equal(css, -1, `${f}: menu.css without a menu`);
    }
    assert.ok(withMenu.length >= MENU_ROUTES.length + 3, `only ${withMenu.length} pages render the menu`);
  });
  test("the menu rules apply on every served menu page @360 (the open sheet is absolutely positioned, the scrim is fixed)", async () => {
    await withPage({ width: 360 }, async (page) => {
      for (const path of FOOTER_ROUTES) {
        await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
        await openMenu(page);
        const pos = await page.evaluate(() => [getComputedStyle(document.querySelector(".menu-sheet")).position, getComputedStyle(document.querySelector(".menu-scrim")).position]);
        assert.deepEqual(pos, ["absolute", "fixed"], path);
      }
    });
  });
  test("a built page has the short footer (ft-short) exactly when it has the burger menu", () => {
    const counts = { short: 0, full: 0 };
    for (const f of pages) {
      const html = readFileSync(f, "utf8");
      const cls = /<footer class="([^"]*\bsite-footer\b[^"]*)"/.exec(html)?.[1].split(" ");
      if (!cls) continue;
      assert.equal(cls.includes("ft-short"), hasMenu(html), f);
      counts[cls.includes("ft-short") ? "short" : "full"]++;
    }
    assert.ok(counts.short > MENU_ROUTES.length && counts.full >= 4, JSON.stringify(counts));
  });
  test("/404 renders no burger menu", async () => {
    const html = await (await fetch(BASE + "/404")).text();
    assert.equal(hasMenu(html), false);
  });
});

describe("HeaderActions `menu` prop is additive and the built pages stay CSP-clean (check 14)", () => {
  const src = readFileSync(join(ROOT, "src", "components", "HeaderActions.astro"), "utf8");
  test("source: `menu` defaults to false and the <details> is only emitted behind it", () => {
    assert.match(src, /const \{[^}]*\bmenu = false\b[^}]*\} = Astro\.props/, "menu must default to false");
    const markup = src.replace(/^\/\/.*$/gm, "").replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/ .*$/gm, "");
    const details = [...markup.matchAll(/<details\b/g)].length;
    assert.equal(details, 1, "exactly one <details> in the template");
    assert.match(src, /menu && \(\s*<details\b/, "the <details> is not guarded by `menu`");
    assert.doesNotMatch(src, /<script[^>]*is:inline/, "the menu script must be bundled, not inline");
  });
  test("built HTML: every page carries no inline <script> except application/ld+json and no on*= attribute (the menu script is a bundled module)", () => {
    const walkAll = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkAll(join(dir, e.name)) : e.name.endsWith(".html") ? [join(dir, e.name)] : []));
    const files = walkAll(join(ROOT, "dist", "client")).filter((f) => !f.includes("book-steps")); // the booking-steps fragment is not a page
    assert.ok(files.length > 10);
    let withModule = 0;
    for (const f of files) {
      const html = readFileSync(f, "utf8");
      const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, a, b]) => !/\bsrc=/.test(a) && !/ld\+json/.test(a) && b.trim());
      assert.deepEqual(inline.map((m) => m[2].slice(0, 50)), [], `${f}: inline script`);
      if (/<details[^>]*class="[^"]*\bmenu\b/.test(html)) {
        assert.match(html, /<script[^>]*type="module"[^>]*src="\/_astro\/[^"]+\.js"|<script[^>]*src="\/_astro\/[^"]+\.js"[^>]*type="module"/, `${f}: the menu page has no bundled module script`);
        withModule++;
      }
    }
    assert.ok(withModule >= 6, `${withModule} menu pages checked`);
  });
});
