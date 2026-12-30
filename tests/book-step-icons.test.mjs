// The wizard's services step shows the same category icon as the profile's service list, on both link pages: a category with a server
// icon (BROWS in the mock) gets that icon, the others the bundled one. No step icon is left without a mask.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./helpers/browser.mjs";
import { rawRequest, requireBase } from "./helpers/env.mjs";
import { bookPage } from "./helpers/book.mjs";
import { ICON_REMOTE } from "./helpers/mock-api.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const icons = (page, scope) => page.locator(`${scope} .ai`).filter({ hasNot: page.locator("*") }).evaluateAll((els) => els.filter((e) => !e.closest("noscript")).map((e) => e.style.getPropertyValue("--src")));

describe("link pages: category icons in the services step", () => {
  for (const [name, slug, path] of [["master", "oksana-ab12", "/book/oksana-ab12?icons-step"], ["salon", "wiz-icons-0001", "/book/s/wiz-icons-0001"]])
    test(`${name}: every category of the step has the profile's icon, the server one included`, async () => {
      // The server icon list is filled behind the first render (stale-while-revalidate): wait until the page names the icon.
      for (let i = 0; !(await rawRequest(path)).body.includes(`data-remote="${ICON_REMOTE}"`); i++) {
        assert.ok(i < 300, "the server icon never reached the markup");
        await new Promise((r) => setTimeout(r, 200));
      }
      const env = await bookPage(browser, slug, { path });
      try {
        const { page, context } = env;
        await context.route(ICON_REMOTE, (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", headers: { "access-control-allow-origin": "*" }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }));
        await page.reload({ waitUntil: "load" }); // the profile probed before the icon route existed
        await page.locator(`[data-screen=profile] .ai[data-remote="${ICON_REMOTE}"][data-ready]`).first().waitFor({ state: "attached" });
        await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
        await page.click("#book-cta");
        await page.waitForSelector("[data-screen=services]:not([hidden])");
        const step = "#svc-list";
        await page.waitForFunction((s) => !document.querySelector(`${s} .ai:not([data-ready])`), step, { timeout: 5000 }).catch(() => {});
        const inStep = await icons(page, step);
        assert.ok(inStep.length >= 2, `category icons in the step: ${inStep.length}`);
        assert.equal(inStep.filter((s) => s === "").length, 0, `icons without a mask: ${JSON.stringify(inStep)}`);
        assert.ok(inStep.includes(`url(${ICON_REMOTE})`) || inStep.includes(`url("${ICON_REMOTE}")`), `server icon: ${JSON.stringify(inStep)}`);
        const profile = await icons(page, "[data-screen=profile]");
        for (const src of inStep) assert.ok(profile.includes(src), `${src} is not on the profile: ${JSON.stringify(profile)}`);
      } finally {
        await env.context.close();
      }
    });
});
