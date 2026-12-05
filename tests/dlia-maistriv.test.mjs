// Phase 059 (+ 056 home redesign) QA: /dlia-maistriv structured data, FAQ, links to it, phone layout of the small shots, 14 px text floor,
// no horizontal scroll at 320, shot track = keyboard stop. HTTP checks read the served HTML; layout checks run Chromium on localhost.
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

describe("shot track tabindex (the track swipes below 1024 px, so it is a keyboard stop at every width)", () => {
  test("tabindex=0 at 360 and at 1280", async () => {
    for (const width of [360, 1280]) {
      const { context, page } = await open(browser, { width });
      try {
        await page.goto(BASE + B2B);
        const track = page.getByRole("group", { name: uk.b2b.shotsLabel });
        await track.waitFor({ state: "attached" });
        assert.equal(await track.getAttribute("tabindex"), "0", `@${width}`);
      } finally {
        await context.close();
      }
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

      test(`${path} @${width}: every visible text element is >= 14 px (exceptions: header items >= 12 px; the decorative aria-hidden caption inside a showcase card, as in the design)`, async () => {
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
              if (el.matches(".showcase > .shot-cap[aria-hidden='true']")) continue; // NAMED EXCEPTION: the mockup caption is decorative (the text beside it says the same)
              if (fs < (el.closest(".site-header") ? 12 : 14)) out.add(`${el.tagName.toLowerCase()}.${el.className} ${fs}px «${n.nodeValue.trim().slice(0, 30)}»`);
            }
            return [...out];
          });
          assert.deepEqual(small, []);
        } finally {
          await context.close();
        }
      });

      test(`${path} @${width}: showcase cards follow the design (${path === "/" ? "step cards on the left of their text, one column, no alternating" : "a swipe track of 72 vw cards"})`, async () => {
        const { context, page } = await open(browser, { width });
        try {
          await page.goto(BASE + path, { waitUntil: "load" });
          if (path === "/") {
            const rows = await page.locator(".steps-grid .showcase").evaluateAll((els) =>
              els.map((card) => {
                const c = card.getBoundingClientRect();
                const t = card.closest("li").querySelector("h3").getBoundingClientRect();
                return { left: Math.round(c.left), w: c.width, beside: Math.abs(c.top - t.top) < c.height && c.right <= t.left + 1 };
              }),
            );
            assert.equal(rows.length, 3);
            assert.equal(new Set(rows.map((r) => r.left)).size, 1, "the cards alternate sides");
            for (const r of rows) {
              assert.ok(r.w > 0 && r.w <= 168.5, `card ${r.w}px wide`);
              assert.ok(r.beside, "the card is not left of its text");
            }
          } else {
            const m = await page.evaluate(() => {
              const t = document.querySelector(".shots-track");
              return { sw: t.scrollWidth, cw: t.clientWidth, cards: [...t.querySelectorAll(".showcase")].map((c) => c.getBoundingClientRect().width) };
            });
            assert.ok(m.sw > m.cw, "the track does not swipe");
            assert.equal(m.cards.length, 3);
            for (const w of m.cards) assert.ok(w > 0 && w <= width * 0.72 + 0.5, `card ${w}px wide`);
          }
        } finally {
          await context.close();
        }
      });
    }
  }
});
