// Phase 101: what /book/{slug} and /book/s/{slug} share exists once. Two guards against the pages growing separate copies again:
// the sources (who may own each shared part) and the served pages (the shared blocks come out with the same elements).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { launch } from "./helpers/browser.mjs";
import { requireBase } from "./helpers/env.mjs";
import { bookPage } from "./helpers/book.mjs";

requireBase();

const SRC = new URL("../src/", import.meta.url);
const read = (file) => readFileSync(new URL(file, SRC), "utf8");
const PAGES = { master: "pages/book/[slug].astro", salon: "pages/book/s/[slug].astro" };
const PROFILES = { master: "components/book/MasterProfile.astro", salon: "components/book/SalonProfile.astro" };
/** An address put together by hand (the pages may join other lists, e.g. services in the description). */
const HAND_ADDRESS = /(street|buildingNo|\.city)\b[^\n]*\.join\(/;
/** Every .astro file under components/ and pages/. */
const ASTRO = ["components", "pages"].flatMap((dir) => readdirSync(new URL(`${dir}/`, SRC), { recursive: true }).map((f) => `${dir}/${f}`)).filter((f) => f.endsWith(".astro"));
const owners = (pattern) => ASTRO.filter((f) => pattern.test(read(f))).sort();

describe("one source: the link-page files", () => {
  const PARTS = [
    ["the tab bar", /data-tabs\b/, "ProfileTabs"],
    ["the address and note", /class="[^"]*\baddr-(line|text|note)\b/, "AddressBlock"],
    ["the service list's categories and rows", /<ServiceTile\s+id=\{sv\.id\}/, "ServiceList"],
    ["the photo row", /data-prow\b/, "PortfolioRow"],
    ["the bottom booking button", /data-book-cta\b|id="book-cta"/, "BookCta"],
    ["the salon master card", /"mcard\b/, "SalonMasterCard"],
  ];
  for (const [what, pattern, owner] of PARTS)
    test(`${what}: only ${owner}.astro writes the markup`, () => assert.deepEqual(owners(pattern), [`components/book/${owner}.astro`]));

  for (const [kind, file] of Object.entries(PROFILES))
    test(`the ${kind} profile uses the shared tabs, address, service list, photo row and book button, with no copy of its own`, () => {
      const source = read(file);
      for (const part of ["ProfileTabs", "AddressBlock", "ServiceList", "PortfolioRow", "BookCta"]) assert.match(source, new RegExp(`<${part}\\b`), part);
      assert.doesNotMatch(source, /ServiceTile|CategoryGroup|serviceNameHints/, "service rows come from ServiceList");
      assert.doesNotMatch(source, /panel-\d|data-panel=/, "panel numbers come from panelProps");
      assert.doesNotMatch(source, HAND_ADDRESS, "addresses are joined by addressLine");
    });

  for (const [kind, file] of Object.entries(PAGES))
    test(`the ${kind} page loads through loadLinkPage and renders through LinkPage`, () => {
      const source = read(file);
      assert.match(source, /await loadLinkPage\(Astro, /);
      assert.match(source, /<LinkPage\b/);
      assert.doesNotMatch(source, /fetch(Master|Salon)Info|noticeResponse|okResponse|<Layout\b|BookNotice|<main\b/);
      assert.doesNotMatch(source, HAND_ADDRESS, "addresses are joined by addressLine");
    });

  test("«can be booked» is read only from bookable.ts: each page calls its function, no page or profile decides for itself", () => {
    assert.match(read(PAGES.master), /bookableMasterServices\(info\)/);
    assert.match(read(PAGES.salon), /bookableSalonServices\(info\)/);
    for (const file of [...Object.values(PAGES), ...Object.values(PROFILES), "components/book/ServiceList.astro"])
      assert.doesNotMatch(read(file), /info\??\.bookable\b|serviceCoverage/, file);
  });
});

describe("one source: the served pages", () => {
  let browser;
  before(async () => (browser = await launch()));
  after(async () => browser?.close());

  /** Tag and classes of the first match and of everything inside it (an inline icon counts as one element: the glyphs differ on purpose). */
  const skeleton = async (path, selectors) => {
    const env = await bookPage(browser, null, { path });
    try {
      return await env.page.evaluate((list) => {
        const walk = (e) => [`${e.tagName.toLowerCase()}.${[...e.classList].sort().join(".")}`, ...(e.tagName === "svg" ? [] : [...e.children].map(walk))];
        return Object.fromEntries(list.map((s) => [s, document.querySelector(s) && walk(document.querySelector(s))]));
      }, selectors);
    } finally {
      await env.context.close();
    }
  };

  test("tab bar, address block, category head, service row, photo and bottom button have the same elements on both pages", async () => {
    const SHARED = [".tabs", ".addr", "[data-panel] [data-cat-group] summary", "[data-panel] .stile", ".prow .pshot", "[data-book-cta]"];
    const [master, salon] = [await skeleton("/book/oksana-ab12", SHARED), await skeleton("/book/s/lavanda-1111", SHARED)];
    for (const s of SHARED) {
      assert.ok(master[s] && salon[s], `${s} is on both pages`);
      assert.deepEqual(salon[s], master[s], s);
    }
  });
});
