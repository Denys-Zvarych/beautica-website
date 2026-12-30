// Phase 092 / 103 (WEB-86, WEB-D12): from 1024 px the footer is a dark mocha sheet (all links in one row, brand left, e-mail and © right); at 768-1023 px the card; below 768 px
// plain rows without card and logo (pages without a burger here, all eight links; pages with the burger: tests/mobile-nav.test.mjs).
// The sheet wins over footer.css / LogoTile by order only (phase D2), so colours are read from the rendered page and compared with the page's own tokens.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, requireBase } from "./helpers/env.mjs";

requireBase();
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

// /404 and /l/booking are the short pages: the footer must end at the bottom of the window there too
const ROUTES = ["/", "/porady/yak-zapysatysia-do-maistra-onlain", "/privacy", "/404", "/l/booking"];
const HREFS = ["/", "/dlia-kliientiv", "/dlia-maistriv", "/porady", "/support", "/delete-account", "/privacy", "/terms"];
const WIDE = [1024, 1280, 1440];
const CLEAR = "rgba(0, 0, 0, 0)";

async function withPage(opts, path, fn) {
  const { context, page, problems } = await open(browser, opts);
  try {
    await page.goto(BASE + path, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.locator("footer.site-footer").waitFor();
    await fn(page);
    // /404 answers with status 404, which Chromium logs as a console error of the document itself
    assert.deepEqual(problems.filter((p) => !(path === "/404" && p.includes("status of 404"))), [], "console/page errors");
  } finally {
    await context.close();
  }
}

/** Computed rgb() of each colour token, resolved by the page. */
const tokens = (page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    const out = {};
    for (const n of ["base", "text", "cream", "faint", "accent-logo"]) {
      probe.style.color = `var(--vt-color-${n})`;
      out[n] = getComputedStyle(probe).color;
    }
    probe.remove();
    return out;
  });

const contrast = (a, b) => {
  const lum = (rgb) => {
    const [r, g, bl] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Boxes and paint of the footer parts. */
const measure = (page) =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(`footer.site-footer ${s}`);
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, mid: r.top + r.height / 2 };
    };
    const footer = document.querySelector("footer.site-footer");
    const container = q(".vt-container");
    const cs = getComputedStyle(container);
    const rights = q(".ft-rights");
    const range = document.createRange();
    range.selectNodeContents(rights);
    const fs = getComputedStyle(footer);
    const face = getComputedStyle(q(".ft-face"));
    const links = [...document.querySelectorAll("footer.site-footer .ft-nav a")];
    return {
      vw: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      footer: box(footer),
      footerBottom: footer.getBoundingClientRect().bottom + scrollY,
      footerBg: fs.backgroundColor,
      radii: [fs.borderTopLeftRadius, fs.borderTopRightRadius, fs.borderBottomRightRadius, fs.borderBottomLeftRadius].map(parseFloat),
      faceBg: face.backgroundColor,
      faceShadow: face.boxShadow,
      left: container.getBoundingClientRect().left + parseFloat(cs.paddingLeft),
      right: container.getBoundingClientRect().right - parseFloat(cs.paddingRight),
      hrefs: links.map((a) => a.getAttribute("href")),
      links: links.map(box),
      texts: links.map((a) => box(a.querySelector(".vt-u"))),
      allLinks: [...footer.querySelectorAll("a")].map(box),
      brand: box(q(".brand")),
      email: box(q(".ft-email")),
      rights: box(rights),
      rightsText: range.getBoundingClientRect().right,
    };
  });

const near = (a, b, msg, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

describe("footer from 1024 px: the dark sheet", () => {
  for (const path of ROUTES)
    for (const width of WIDE) {
      test(`1 @${width} ${path}: full width, at the page bottom, mocha, top corners only, bare card, 160 px`, async () => {
        await withPage({ width, height: 900 }, path, async (page) => {
          const c = await tokens(page);
          const m = await measure(page);
          near(m.footer.left, 0, "left edge");
          near(m.footer.width, m.vw, "width");
          near(m.footerBottom, m.pageHeight, "footer ends at the page bottom");
          assert.equal(m.footerBg, c.text);
          assert.ok(m.radii[0] > 0 && m.radii[1] > 0, `top radii ${m.radii}`);
          assert.deepEqual(m.radii.slice(2), [0, 0]);
          assert.equal(m.faceBg, CLEAR);
          assert.equal(m.faceShadow, "none");
          near(m.footer.height, 160, "height");
        });
      });

      test(`2 @${width} ${path}: eight links on one row edge to edge, brand / e-mail / © on the second`, async () => {
        await withPage({ width, height: 900 }, path, async (page) => {
          const m = await measure(page);
          assert.deepEqual(m.hrefs, HREFS);
          m.links.forEach((l, i) => near(l.top, m.links[0].top, `link ${i} row`));
          m.links.slice(1).forEach((l, i) => assert.ok(l.left >= m.links[i].right - 0.5, `link ${i + 1} overlaps or is out of order`));
          near(m.texts[0].left, m.left, "first link starts at the container's left edge");
          near(m.texts.at(-1).right, m.right, "last link ends at the container's right edge");
          near(m.brand.left, m.left, "brand starts at the left edge", 8);
          near(m.email.mid, m.brand.mid, "e-mail on the logo row");
          near(m.rights.mid, m.brand.mid, "© on the logo row");
          assert.ok(m.brand.top >= m.links[0].bottom - 0.5, "second row is below the links");
          assert.ok(m.brand.right < m.email.left && m.email.right <= m.rights.left, "brand, then e-mail, then ©");
          near(m.rightsText, m.right, "© ends at the right edge");
          m.allLinks.forEach((l, i) => assert.ok(l.width >= 48 - 0.01 && l.height >= 48 - 0.01, `link ${i}: ${l.width}x${l.height}`));
          assert.ok(m.scrollWidth <= m.vw, "horizontal scroll");
        });
      });
    }

  for (const path of ROUTES)
    test(`3 @1280 ${path}: cream text and faint ©, axe clean, underline >= 3:1`, async () => {
      // reducedMotion: the current page's underline and the reveal styles are read at rest
      await withPage({ width: 1280, height: 900, reducedMotion: "reduce" }, path, async (page) => {
        const c = await tokens(page);
        const paint = await page.evaluate(() => ({
          text: [...document.querySelectorAll("footer.site-footer :is(.ft-l, .vt-wordmark)")].map((e) => getComputedStyle(e).color),
          rights: getComputedStyle(document.querySelector("footer .ft-rights")).color,
          lines: [...document.querySelectorAll("footer.site-footer .vt-u")].map((e) => getComputedStyle(e, "::after").backgroundColor),
        }));
        assert.equal(paint.text.length, 10);
        for (const color of paint.text) assert.equal(color, c.cream);
        assert.equal(paint.rights, c.faint);
        for (const color of paint.lines) {
          assert.equal(color, c["accent-logo"]);
          assert.ok(contrast(color, c.text) >= 3, `underline contrast ${contrast(color, c.text)}`);
        }
        await page.evaluate(AXE);
        const r = await page.evaluate(() => axe.run(document.querySelector("footer.site-footer"), { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
        assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(" ")}`), []);
      });
    });

  const TARGETS = [["page link", 'footer .ft-nav a[href="/terms"]'], ["logo", "footer .brand"], ["e-mail", "footer .ft-email"]];
  for (const [name, selector] of TARGETS)
    test(`4 @1280 keyboard focus on the ${name}: visible cream ring, >= 3:1`, async () => {
      await withPage({ width: 1280 }, "/privacy", async (page) => {
        const c = await tokens(page);
        const el = page.locator(selector);
        await el.focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Shift+Tab");
        const ring = await el.evaluate((e) => {
          const s = getComputedStyle(e);
          return { visible: e.matches(":focus-visible"), style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor };
        });
        assert.equal(ring.visible, true, "not :focus-visible");
        assert.equal(ring.style, "solid");
        assert.ok(ring.width >= 2, `ring width ${ring.width}`);
        assert.equal(ring.color, c.cream);
        assert.ok(contrast(ring.color, c.text) >= 3);
      });
    });

  const underline = (page) => page.locator('footer .ft-nav a[href="/terms"] .vt-u').evaluate((e) => new DOMMatrix(getComputedStyle(e, "::after").transform).a);

  test("4 @1280 hover: the underline grows from nothing to the full label", async () => {
    await withPage({ width: 1280 }, "/privacy", async (page) => {
      await page.locator("footer .brand").scrollIntoViewIfNeeded();
      assert.equal(await underline(page), 0);
      await page.locator('footer .ft-nav a[href="/terms"]').hover();
      await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('footer .ft-nav a[href="/terms"] .vt-u'), "::after").transform).a === 1);
    });
  });

  test("4 @1280 reduced motion: no transition on the underline or the logo tile", async () => {
    await withPage({ width: 1280, reducedMotion: "reduce" }, "/privacy", async (page) => {
      const d = await page.evaluate(() => [
        getComputedStyle(document.querySelector("footer .vt-u"), "::after").transitionDuration,
        getComputedStyle(document.querySelector("footer .tile")).transitionDuration,
      ]);
      assert.deepEqual(d, ["0s", "0s"]);
      assert.equal(await page.locator("footer .tile").evaluate((e) => getComputedStyle(e).boxShadow), "none");
    });
  });
});

describe("footer at 768-1023 px: still the card", () => {
  for (const path of ROUTES)
    for (const width of [768, 1023])
      test(`5 @${width} ${path}: transparent footer, the card keeps its base background and shadow`, async () => {
        await withPage({ width }, path, async (page) => {
          const c = await tokens(page);
          const m = await measure(page);
          assert.equal(m.footerBg, CLEAR);
          assert.equal(m.faceBg, c.base);
          assert.notEqual(m.faceShadow, "none");
          assert.ok(m.scrollWidth <= m.vw, "horizontal scroll");
        });
      });
});

describe("phone footer on the pages without a burger: eight links as plain rows", () => {
  for (const path of ["/404", "/l/invite", "/l/booking", "/l/review"])
    for (const [width, height] of [[320, 205], [360, 157]])
      test(`6 @${width} ${path}: eight links and the e-mail visible, >= 48 px, no overlap, no logo, no card, ${height} px`, async () => {
        await withPage({ width }, path, async (page) => {
          const m = await measure(page);
          assert.deepEqual(m.hrefs, HREFS);
          const shown = [...m.links, m.email];
          shown.forEach((l, i) => assert.ok(l.width >= 48 - 0.01 && l.height >= 48 - 0.01, `link ${i}: ${l.width}x${l.height}`));
          shown.forEach((a, i) => shown.slice(i + 1).forEach((b, j) =>
            assert.ok(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5, `links ${i} and ${i + j + 1} overlap`)));
          assert.equal(m.brand.width, 0, "the footer logo is visible");
          assert.equal(m.footerBg, CLEAR);
          assert.equal(m.faceBg, CLEAR);
          assert.equal(m.faceShadow, "none");
          near(m.footer.height, height, "height");
          assert.ok(m.scrollWidth <= m.vw, "horizontal scroll");
        });
      });
});
