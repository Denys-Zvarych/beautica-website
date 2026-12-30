// An access gate in front of the site (Cloudflare Access on staging) redirects every request without its cookie to another origin. The
// salon wizard's steps are a same-origin fetch, so it must send that cookie; the backend API calls must never carry credentials.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./helpers/browser.mjs";
import { BASE, MOCK_API, requireBase } from "./helpers/env.mjs";
import { salonPage, toConfirm } from "./helpers/salon.mjs";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

test("behind a cookie gate the salon wizard opens and books on; the API gets no cookie", async () => {
  const env = await salonPage(browser, "wiz-gate-0001");
  try {
    const { page, context } = env;
    await context.addCookies([{ name: "CF_Authorization", value: "pass", url: BASE }]); // cookies ignore the port: a credentialed API call would carry it
    const gate = [];
    await context.route(`${BASE}/book-steps/salon`, async (route) => {
      const passed = /CF_Authorization=pass/.test((await route.request().allHeaders()).cookie ?? "");
      gate.push(passed);
      return passed ? route.fallback() : route.fulfill({ status: 302, headers: { location: "https://team.cloudflareaccess.com/cdn-cgi/access/login/site" } });
    });
    const api = [];
    page.on("request", (r) => r.url().startsWith(MOCK_API) && api.push(r));
    await page.click("#book-cta");
    await page.locator("[data-screen=services]:not([hidden]), #book-cta-error").first().waitFor();
    assert.equal(await page.locator("#book-cta-error").count(), 0, "the wizard shows its load error");
    assert.ok(gate.length > 0 && gate.every(Boolean), `gate answers: ${gate}`);
    await page.goBack();
    await page.locator("[data-screen=profile]:not([hidden])").waitFor();
    await toConfirm(page, "501118877");
    assert.ok(api.length >= 4, `API calls: ${api.length}`);
    for (const r of api) {
      const h = await r.allHeaders();
      assert.equal(h.cookie, undefined, `cookie sent to ${r.url()}`);
    }
  } finally {
    await env.context.close();
  }
});
