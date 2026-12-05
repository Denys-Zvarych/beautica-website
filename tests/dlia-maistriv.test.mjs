// Phase 059 (+ 056 home redesign) QA: /dlia-maistriv structured data, FAQ, links to it, phone layout of the small shots, 14 px text floor,
// no horizontal scroll at 320, shot-track tabindex only from 768 px. HTTP checks read the served HTML; layout checks run Chromium on localhost.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const SITE = "https://beautica.app";
const B2B = "/dlia-maistriv";
const text = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [].concat(JSON.parse(m[1])));

describe("/dlia-maistriv structured data and copy", () => {
  test("JSON-LD: BreadcrumbList is Головна (1, /) then Для майстрів і салонів (2, /dlia-maistriv)", async () => {
    const { body } = await rawRequest(B2B);
    const crumbs = jsonLd(body).find((n) => n["@type"] === "BreadcrumbList");
    assert.ok(crumbs, "no BreadcrumbList");
    assert.deepEqual(
      crumbs.itemListElement.map((i) => [i.position, i.name, i.item ?? i["@id"]]),
      [
        [1, uk.b2b.crumbHome, `${SITE}/`],
        [2, uk.b2b.crumbHere, `${SITE}${B2B}`],
      ],
    );
  });

  test("JSON-LD: WebPage names this URL in Ukrainian; no FAQPage type anywhere", async () => {
    const { body } = await rawRequest(B2B);
    const nodes = jsonLd(body);
    const page = nodes.find((n) => n["@type"] === "WebPage");
    assert.ok(page, "no WebPage");
    assert.equal(page.url, `${SITE}${B2B}`);
    assert.equal(page.name, uk.b2b.h1);
    assert.equal(page.inLanguage, "uk");
    assert.equal(JSON.stringify(nodes).includes("FAQPage"), false, "FAQPage is not allowed (README SEO checklist)");
  });

  test("visible breadcrumb nav links Головна to / and marks the current page", async () => {
    const { body } = await rawRequest(B2B);
    const nav = body.match(new RegExp(`<nav aria-label="${uk.b2b.crumbsLabel}"[^>]*>[\\s\\S]*?</nav>`))?.[0];
    assert.ok(nav, "no breadcrumb nav");
    assert.match(nav, /<a href="\/"[^>]*>/);
    assert.match(nav, /aria-current="page"/);
  });

  test("FAQ: the iOS answer says «лютому–березні 2027» and the Play answer is not promising a live iOS app", async () => {
    const { body } = await rawRequest(B2B);
    const faq = [...body.matchAll(/<details[\s\S]*?<\/details>/g)].map((m) => text(m[0]));
    assert.equal(faq.length, 5, "5 FAQ items");
    assert.ok(faq.some((f) => f.includes("лютому–березні 2027")), "iOS FAQ answer lost its date");
    assert.equal(uk.b2b.a5.includes("лютому–березні 2027"), true);
    assert.equal(/App Store.*(доступн|завантаж)/i.test(faq.join(" ")) && !/очікуємо/.test(faq.join(" ")), false);
  });

  test("no Russian-only letters (ы э ъ ё) in the visible text of / and /dlia-maistriv", async () => {
    for (const path of ["/", B2B]) {
      const t = text((await rawRequest(path)).body);
      assert.deepEqual(t.match(/[ыэъё]/gi) ?? [], [], `${path} has Russian-looking letters`);
    }
  });

  test("og:image is the page's own file, served 200 as image/png, for / and /dlia-maistriv", async () => {
    for (const [path, img] of [["/", "/og/home.png"], [B2B, "/og/dlia-maistriv.png"]]) {
      const { body } = await rawRequest(path);
      assert.equal(body.match(/<meta property="og:image" content="([^"]*)"/)?.[1], SITE + img);
      assert.equal(body.match(/<meta name="twitter:image" content="([^"]*)"/)?.[1], SITE + img);
      const file = await rawRequest(img);
      assert.equal(file.status, 200);
      assert.match(file.headers["content-type"], /^image\/png/);
    }
  });
});

describe("links to /dlia-maistriv", () => {
  const PAGES = ["/", B2B, "/privacy", "/terms", "/support", "/delete-account", "/not-a-real-page"];
  for (const path of PAGES) {
    test(`${path}: the footer links to /dlia-maistriv with «${uk.footer.forMasters}»`, async () => {
      const { body } = await rawRequest(path);
      const footer = body.match(/<footer[\s\S]*?<\/footer>/)?.[0];
      assert.ok(footer, "no <footer>");
      const link = footer.match(/<a[^>]*href="\/dlia-maistriv"[^>]*>([\s\S]*?)<\/a>/);
      assert.ok(link, "footer lacks the link");
      assert.equal(text(link[1]), uk.footer.forMasters);
    });
  }

  test("/: the masters card inside <main> links to /dlia-maistriv", async () => {
    const { body } = await rawRequest("/");
    const main = body.match(/<main[\s\S]*?<\/main>/)[0];
    assert.match(main, /<a[^>]*href="\/dlia-maistriv"/);
  });

  test("the header of /dlia-maistriv marks «Для майстрів» as the current page", async () => {
    const { body } = await rawRequest(B2B);
    const header = body.match(/<header[\s\S]*?<\/header>/)[0];
    assert.match(header, /href="\/dlia-maistriv"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/dlia-maistriv"/);
  });
});

describe("shot track tabindex (keyboard stop only when the track scrolls, >= 768 px)", () => {
  test("360: no tabindex; 1280: tabindex=0; back to 360: removed again (same page, live resize)", async () => {
    const { context, page } = await open(browser, { width: 360 });
    try {
      await page.goto(BASE + B2B);
      const track = page.getByRole("group", { name: uk.b2b.shotsLabel });
      await track.waitFor({ state: "attached" });
      await page.waitForFunction(() => document.querySelector(".shots-track") && !document.querySelector(".shots-track").hasAttribute("tabindex"));
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.waitForFunction(() => document.querySelector(".shots-track").getAttribute("tabindex") === "0");
      await page.setViewportSize({ width: 360, height: 800 });
      await page.waitForFunction(() => !document.querySelector(".shots-track").hasAttribute("tabindex"));
    } finally {
      await context.close();
    }
  });
});

describe("phone layout", () => {
  for (const width of [320, 360]) {
    for (const path of ["/", B2B]) {
      test(`${path} @${width}: no horizontal scroll`, async () => {
        const { context, page, problems } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
          assert.ok(m.sw <= m.cw, `scrollWidth ${m.sw} > clientWidth ${m.cw}`);
          assert.deepEqual(problems, []);
        } finally {
          await context.close();
        }
      });

      test(`${path} @${width}: every visible text element is >= 14 px (header items >= 12 px, one-row header below 400)`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const small = await page.evaluate(() => {
            const out = new Set();
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (!n.nodeValue.trim()) continue;
              const el = n.parentElement;
              if (el.closest("script, style, noscript")) continue;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue; // closed <details>, sr-only
              const fs = parseFloat(getComputedStyle(el).fontSize);
              if (fs < (el.closest(".site-header") ? 12 : 14)) out.add(`${el.tagName.toLowerCase()}.${el.className} ${fs}px «${n.nodeValue.trim().slice(0, 30)}»`);
            }
            return [...out];
          });
          assert.deepEqual(small, []);
        } finally {
          await context.close();
        }
      });

      test(`${path} @${width}: side-by-side phone shots are <= 168 px wide, beside their text`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          const rows = await page.locator(".vt-side").evaluateAll((els) =>
            els.map((row) => {
              const frame = row.querySelector(".vt-side-media").getBoundingClientRect();
              const body = [...row.children].find((c) => !c.classList.contains("vt-side-media")) ?? row;
              const rb = body.getBoundingClientRect();
              return { w: frame.width, sideBySide: Math.abs(frame.top - rb.top) < frame.height && (frame.right <= rb.left + 1 || rb.right <= frame.left + 1) };
            }),
          );
          assert.ok(rows.length >= 3, `${rows.length} .vt-side rows`);
          for (const r of rows) {
            assert.ok(r.w > 0 && r.w <= 168.5, `shot ${r.w}px wide`);
            assert.ok(r.sideBySide, "shot is not beside its text");
          }
        } finally {
          await context.close();
        }
      });
    }
  }
});
