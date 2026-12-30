// The Book button on each service row of the link pages (tab «Послуги»): the master page (phase 088, GST-112) and the salon page (SAL-77).
// Browser + mock backend. Numbers in the test names are the phase doc's checks. Slugs of its own: rowbook-0881, rowlong-0882, wiz-row*.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, open } from "./helpers/browser.mjs";
import { BASE, MOCK_API, TOKEN, rawRequest, requireBase, uk } from "./helpers/env.mjs";
import { bookPage, callsTo, mockLog, logMark, pickableDay, fillContact, SVC_ID, PNG, MASTER_TAB } from "./helpers/book.mjs";
import { SVC, DUP_SVC, LONG_SVC, LONG_CATS } from "./helpers/mock-api.mjs";
import { wizAssign } from "./helpers/mock-api.mjs";
import { M2, M3, S1, S3, S4, salonPage, pickServices, toggleMaster, clickAndLoadDays, scheduleMaster, verifyOtp } from "./helpers/salon.mjs";
import { pluralServices } from "../src/lib/booking/format.ts";

requireBase();
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const SLUG = "rowbook-0881";
const [CLASSIC, GEL, PEDI, BROWS] = SVC.map((s) => s.name);
const bookName = (service) => uk.book.master.bookService.replace("{service}", service);
const rowButton = (page, service) => page.getByRole("button", { name: bookName(service), exact: true });
const screen = (page) => page.locator("[data-screen]:not([hidden])").getAttribute("data-screen");
const onScreen = (page, name) => page.waitForSelector(`[data-screen=${name}]:not([hidden])`);
const pressed = (page) => page.locator("#svc-list [data-id][aria-pressed=true]").evaluateAll((els) => els.map((e) => e.dataset.id));
const openStates = (page) => page.locator(`[data-panel='${MASTER_TAB.services}'] [data-cat-group]`).evaluateAll((els) => els.map((e) => e.open));
const summary = (page, i) => page.locator(`[data-panel='${MASTER_TAB.services}'] summary`).nth(i);
/** Two frames: whatever the last tap or answer queued has run and been laid out. */
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const EXPECTED_PROBLEMS = /status of (409|401|429|503|400)|net::ERR_FAILED|Failed to fetch dynamically imported module/;
const noProblems = (env) => assert.deepEqual(env.problems.filter((p) => !EXPECTED_PROBLEMS.test(p)), [], "no console / page errors");

/** A booking page with the «Послуги» tab selected. */
async function withServices(slug, opts, fn) {
  const env = await bookPage(browser, slug, opts);
  try {
    await env.page.click(`[data-tab="${MASTER_TAB.services}"]`);
    await fn(env);
    noProblems(env);
  } finally {
    await env.context.close();
  }
}
/** Holds the first request matching `url` until release(). `seen` resolves when it has been made. */
async function hold(context, url) {
  let release, arrived;
  const gate = new Promise((r) => (release = r));
  const seen = new Promise((r) => (arrived = r));
  await context.route(url, async (route) => {
    arrived();
    await gate;
    return route.fallback();
  });
  return { seen, release };
}
const APP_CHUNK = /\/_astro\/app\.[^/]+\.js$/;
/** Records every bookable-days request's service ids. */
function daysAsked(page) {
  const asked = [];
  page.on("request", (r) => r.url().includes("/bookable-days") && asked.push(new URL(r.url()).searchParams.getAll("serviceId")));
  return asked;
}
async function dateToTime(page) {
  await page.click(`[data-day="${await pickableDay(page)}"]`);
  await page.click("#cta-date");
  await page.waitForSelector("#slots .slot");
  await page.locator("#slots .slot").nth(2).click();
}
/** Browser Back until the profile; each step is waited for, so no Back overtakes the one before. */
async function backToProfile(page, through) {
  for (const step of [...through, "profile"]) {
    await page.goBack();
    await onScreen(page, step);
  }
}

describe("a tap on a service row", () => {
  test("1: the second service opens the date step for that service only", async () => {
    await withServices(SLUG, {}, async ({ page }) => {
      const asked = daysAsked(page);
      const answered = page.waitForResponse((r) => r.url().includes("/bookable-days"));
      await rowButton(page, GEL).click();
      await onScreen(page, "date");
      await answered;
      assert.deepEqual(asked, [[SVC_ID.gel]]);
      const shelf = page.locator("[data-sb=date]");
      assert.match(await shelf.locator(".sum").innerText(), new RegExp(pluralServices(1)));
      await shelf.locator(".sum").click();
      assert.deepEqual(await shelf.locator(".sel-entry .t-strong").allInnerTexts(), [GEL]);
    });
  });

  for (const [how, back] of [
    ["browser Back", (page) => page.goBack()],
    ["the on-page arrow", (page) => page.locator("[data-screen]:not([hidden]) [data-back]").click()],
  ]) {
    test(`2: ${how} goes to the picker with that service ticked, then to the same place on the profile`, async () => {
      // 500 px tall: the tapped row is below the first screen, so a return to the top would leave it out of view.
      await withServices(SLUG, { height: 500 }, async ({ page }) => {
        const url = page.url();
        await summary(page, 1).click();
        const opened = await openStates(page);
        assert.deepEqual(opened, [true, true, false]);
        await rowButton(page, PEDI).click();
        await onScreen(page, "date");
        await back(page);
        await onScreen(page, "services");
        assert.deepEqual(await pressed(page), [SVC_ID.pedi]);
        await back(page);
        await onScreen(page, "profile");
        await settle(page);
        assert.equal(await page.locator(`[data-tab="${MASTER_TAB.services}"]`).getAttribute("aria-selected"), "true");
        assert.deepEqual(await openStates(page), opened);
        assert.equal(await rowButton(page, PEDI).evaluate((b) => b === document.activeElement), true, "focus is on the tapped button");
        const at = await rowButton(page, PEDI).evaluate((b) => ({ top: b.getBoundingClientRect().top, bottom: b.getBoundingClientRect().bottom, h: innerHeight, y: scrollY }));
        assert.ok(at.top >= 0 && at.bottom <= at.h, `the button is in view: ${JSON.stringify(at)}`);
        assert.ok(at.y > 0, "not at the top of the page");
        assert.equal(page.url(), url);
      });
    });
  }

  test("3: it drops the earlier services, day and time", async () => {
    await withServices(SLUG, {}, async ({ page }) => {
      await page.click("#book-cta");
      await onScreen(page, "services");
      await page.click(`#svc-list [data-id="${SVC_ID.classic}"]`);
      await page.click(`#svc-list [data-id="${SVC_ID.gel}"]`);
      await page.click("#cta-services");
      await dateToTime(page);
      await backToProfile(page, ["date", "services"]);
      await summary(page, 2).click();
      await rowButton(page, BROWS).click();
      await onScreen(page, "date");
      assert.deepEqual(await pressed(page), [SVC_ID.brows]);
      assert.equal(await page.locator("#grid [data-day][aria-pressed=true]").count(), 0, "no day chosen");
      assert.equal(await page.locator("#cta-date").isDisabled(), true);
    });
  });

  test("4: taps while the script is still loading open one date step, for the first row", async () => {
    await withServices(SLUG, { hasTouch: true }, async ({ page, context }) => {
      const chunk = await hold(context, APP_CHUNK);
      const asked = daysAsked(page);
      const length = await page.evaluate(() => history.length);
      await rowButton(page, GEL).tap();
      await chunk.seen;
      await rowButton(page, GEL).tap();
      await rowButton(page, CLASSIC).tap();
      assert.equal(await screen(page), "profile", "nothing opens before the script arrives");
      const answered = page.waitForResponse((r) => r.url().includes("/bookable-days"));
      chunk.release();
      await onScreen(page, "date");
      await answered;
      await settle(page);
      assert.deepEqual(asked, [[SVC_ID.gel]]);
      assert.equal((await page.evaluate(() => history.length)) - length, 2);
    });
  });

  test("5: a script that fails to load shows the message and opens nothing; a tap after a reload works", async () => {
    await withServices(SLUG, {}, async ({ page, context }) => {
      await context.route(APP_CHUNK, (r) => r.abort("failed"));
      await rowButton(page, GEL).click();
      const alert = page.locator("#book-cta-error");
      await alert.waitFor({ state: "attached" });
      assert.equal(await alert.textContent(), uk.book.notice.unavailable.text);
      assert.equal(await alert.getAttribute("role"), "alert");
      assert.equal(await screen(page), "profile");
      await context.unroute(APP_CHUNK);
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
      await page.click(`[data-tab="${MASTER_TAB.services}"]`);
      await rowButton(page, GEL).click();
      await onScreen(page, "date");
    });
  });

  test("6: while the SMS code request runs another row does nothing; the answer keeps the original service", async () => {
    await withServices(SLUG, {}, async ({ page, context }) => {
      const sms = await hold(context, `${MOCK_API}/api/v1/book/otp/send`);
      await rowButton(page, CLASSIC).click();
      await onScreen(page, "date");
      await dateToTime(page);
      await page.click("#cta-time");
      await fillContact(page, { name: "Рядок", phone: "671238806" });
      await page.click("#cta-contact");
      await sms.seen;
      await backToProfile(page, ["time", "date", "services"]);
      await rowButton(page, GEL).click();
      await settle(page);
      assert.equal(await screen(page), "profile");
      assert.equal(await page.evaluate(() => history.state?.bk ?? null), null);
      sms.release();
      await onScreen(page, "otp");
      await page.locator("#otp input").fill("123456");
      await onScreen(page, "confirm");
      const card = await page.locator("#confirm-card").innerText();
      assert.ok(card.includes(CLASSIC), card);
      assert.equal(card.includes(GEL), false, card);
    });
  });

  test("7: the bottom button after a row visit opens the picker and returns to the top, as before", async () => {
    await withServices(SLUG, { height: 500 }, async ({ page }) => {
      await summary(page, 1).click();
      await rowButton(page, PEDI).click();
      await onScreen(page, "date");
      await backToProfile(page, ["services"]);
      await page.click("#book-cta");
      await onScreen(page, "services");
      assert.equal(await page.evaluate(() => scrollY), 0, "the picker opens at the top");
      await backToProfile(page, []);
      await settle(page);
      assert.equal(await rowButton(page, PEDI).evaluate((x) => x === document.activeElement), false, "the row is forgotten");
    });
  });

  test("8: analytics: service_selected once with count 1; a booking from a row emits the usual funnel", async () => {
    const spy = () => {
      window.__events = [];
      window.umami = { track: (e, p) => window.__events.push({ e, p }) };
    };
    await withServices(SLUG, { init: spy }, async ({ page }) => {
      const events = () => page.evaluate(() => window.__events);
      const mark = await logMark();
      await rowButton(page, CLASSIC).click();
      await onScreen(page, "date");
      assert.deepEqual((await events()).filter((x) => x.e === "service_selected").map((x) => x.p.count), [1]);
      await dateToTime(page);
      await page.click("#cta-time");
      await fillContact(page, { name: "Воронка", phone: "671238808" });
      await page.click("#cta-contact");
      await onScreen(page, "otp");
      await page.locator("#otp input").fill("123456");
      await onScreen(page, "confirm");
      await page.click("#cta-confirm");
      await page.waitForSelector("#done-card", { state: "visible" });
      assert.deepEqual((await events()).map((x) => x.e), ["link_open", "profile_view", "service_selected", "slot_selected", "otp_requested", "otp_verified", "booking_confirmed"]);
      const posts = callsTo(await mockLog(() => true, mark), "POST", `/book/${SLUG}/booking`);
      assert.equal(posts.length, 1);
      assert.deepEqual(posts[0].body.masterServiceIds ?? [posts[0].body.serviceId], [SVC_ID.classic]);
    });
  });
});

describe("the button on the page", () => {
  for (const width of [320, 360]) {
    test(`9: @${width} the buttons appear without any layout shift and no row changes height`, async () => {
      const env = await open(browser, { width, height: 800 });
      const { page, context } = env;
      try {
        await context.route("https://media.beautica.test/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
        // The tabs and reviews chunks stay held for the whole test (they hide panels): the only thing that changes is what main.js does.
        const others = [await hold(context, /\/_astro\/tabs\.[^/]+\.js$/), await hold(context, /\/_astro\/reviews\.[^/]+\.js$/)];
        const main = await hold(context, /\/_astro\/main\.[^/]+\.js$/);
        await context.addInitScript(() => {
          window.__cls = 0;
          new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(`${BASE}/book/rowlong-0882`, { waitUntil: "commit" });
        await main.seen;
        await page.locator(".shelf").waitFor({ state: "attached" });
        await page.locator(`[data-panel='${MASTER_TAB.services}']`).evaluate((e) => e.scrollIntoView());
        await page.evaluate(() => document.fonts.ready);
        await settle(page);
        const rows = () => page.locator(`[data-panel='${MASTER_TAB.services}'] .stile`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
        const before = await rows();
        assert.ok(before.length > 0 && before.every((h) => h > 0), "the rows are laid out: not an empty or hidden list");
        assert.equal(before.length, LONG_SVC.length);
        assert.equal(await page.locator("[data-book-service]:visible").count(), 0);
        await page.evaluate(() => (window.__cls = 0));
        main.release();
        await page.locator("[data-book-service]").first().waitFor({ state: "visible" });
        await settle(page);
        await settle(page);
        assert.equal(await page.locator("[data-book-service]:visible").count(), LONG_SVC.length);
        assert.deepEqual(await rows(), before);
        assert.equal(await page.evaluate(() => window.__cls), 0);
        others.forEach((o) => o.release());
      } finally {
        await context.close();
      }
    });
  }

  for (const [slug, kind] of [["rowlong-0882", "master"], ["s/salonlongcat-7103", "salon"]]) for (const width of [320, 360, 768, 1280]) {
    test(`10: ${kind} @${width} 48 px tap areas that do not overlap, no horizontal scroll, long names whole`, async () => {
      await withServices(slug, { width }, async ({ page }) => {
        const buttons = page.locator("[data-book-service]:visible");
        await buttons.first().waitFor();
        assert.equal(await buttons.count(), LONG_SVC.length);
        const boxes = await buttons.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
        for (const b of boxes) assert.deepEqual([Math.round(b.width), Math.round(b.height)], [48, 48]);
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `tap areas overlap: ${JSON.stringify([a, b])}`)));
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0, "no horizontal scroll");
        const names = page.locator(`[data-panel='${MASTER_TAB.services}'] .stile .name, [data-panel='${MASTER_TAB.services}'] summary .lbl`);
        assert.deepEqual((await names.allInnerTexts()).map((s) => s.trim()), [LONG_CATS[0].name, ...LONG_SVC.map((s) => s.name)]);
        const cut = await names.evaluateAll((els) =>
          els.filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1 || e.getBoundingClientRect().right > e.closest(".stile, summary").getBoundingClientRect().right).map((e) => e.textContent),
        );
        assert.deepEqual(cut, [], "cut names");
      });
    });
  }

  test("11: the accessible name carries the service and its hint; Enter and Space open the flow", async () => {
    await withServices("dupcopy-0361", {}, async ({ page }) => {
      await summary(page, 1).click();
      const rows = await page.locator(`[data-panel='${MASTER_TAB.services}'] .stile`).evaluateAll((els) => els.map((e) => ({ shown: e.querySelector(".name").textContent.replace(/\s+/g, " ").trim(), label: e.querySelector("[data-book-service]").getAttribute("aria-label") })));
      assert.equal(rows.length, DUP_SVC.length);
      const spaces = (s) => s.replace(/\s+/g, " "); // the duration has a no-break space
      for (const r of rows) assert.equal(spaces(r.label), spaces(bookName(r.shown)));
      const same = rows.filter((r) => r.shown.startsWith(DUP_SVC[0].name));
      assert.equal(new Set(same.map((r) => r.label)).size, 2, "two services of one name are told apart");
      for (const r of same) assert.match(r.shown, / · \S/);
      for (const [i, key] of ["Enter", "Space"].entries()) {
        const button = rowButton(page, same[i].shown);
        await button.focus();
        await page.keyboard.press(key);
        await onScreen(page, "date");
        assert.deepEqual(await pressed(page), [DUP_SVC[i].id], key);
        await backToProfile(page, ["services"]);
      }
    });
  });

  test("12: a master who cannot be booked has the notice and no button", async () => {
    const env = await bookPage(browser, "closed-aaaa");
    try {
      assert.ok((await env.page.locator("body").innerText()).includes(uk.book.notice.unbookable.text));
      assert.equal(await env.page.locator("[data-book-service], .sbook").count(), 0);
      noProblems(env);
    } finally {
      await env.context.close();
    }
  });

  test("13: the salon wizard, the service picker and the cancel page have no row button; no wrapping category there; the salon page wraps like the master page", async () => {
    /** The document plus the stylesheets it links. */
    const withCss = async (path) => {
      const res = await rawRequest(path);
      assert.equal(res.status, 200, path);
      const css = await Promise.all([...res.body.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map(async (m) => (await rawRequest(m[1])).body));
      return [res.body, ...css].join("\n");
    };
    const wrapped = (html) => [...html.matchAll(/class="(lbl t-sub13[^"]*)"/g)].filter((m) => !/\bellipsis\b/.test(m[1]));
    const master = await withCss(`/book/${SLUG}`);
    assert.match(master, /data-book-service/, "positive control");
    assert.match(master, /\.sbook/, "positive control: the row button CSS");
    assert.ok(wrapped(master).length > 0, "positive control: wrapping category names");
    const picker = /<template id="book-steps">([\s\S]*)<\/template>/.exec(master)?.[1];
    assert.ok(picker?.includes('id="svc-list"'), "the picker template");
    const salon = await withCss("/book/s/lavanda-1111");
    assert.equal(wrapped(salon).length, [...salon.matchAll(/class="lbl t-sub13/g)].length, "salon page: every category name wraps (GST-131)");
    assert.ok(wrapped(salon).length > 0, "salon page: has categories");
    for (const [name, html] of [
      ["salon wizard fragment", await withCss("/book-steps/salon")],
      ["service picker template", picker],
      ["cancel page", await withCss(`/book/cancel/${TOKEN}`)],
    ]) {
      assert.equal(/sbook|data-book-service/.test(html), false, `${name}: row button`);
      assert.deepEqual(wrapped(html).map((m) => m[1]), [], `${name}: wrapping category name`);
    }
  });
});

describe("salon page: the row button (SAL-77)", () => {
  const onServices = async (slug, opts, fn) => {
    const env = await salonPage(browser, slug, opts);
    try {
      await env.page.click('[data-tab="2"]');
      await env.page.locator("#panel-2 summary").nth(1).click(); // «Оформлення брів»
      await fn(env);
      noProblems(env);
    } finally {
      await env.context.close();
    }
  };
  const button = (page, s) => page.locator(`#panel-2 [data-book-service="${s.id}"]`);
  const listed = (page) => page.locator("#master-list input").evaluateAll((e) => e.map((x) => [x.dataset.master, x.checked]));
  const focused = (page) => page.evaluate(() => document.activeElement?.dataset.bookService);

  test("opens «Майстри» with only that service; in-page and browser Back return to «Послуги» with the category open and focus on the button; Forward and reload stay consistent", async () => {
    await onServices("wiz-row-0001", {}, async ({ page }) => {
      assert.equal(await page.getByRole("button", { name: bookName(S3.name), exact: true }).count(), 1);
      const box = await button(page, S3).boundingBox();
      assert.ok(box.width >= 48 && box.height >= 48);
      const length = await page.evaluate(() => history.length);
      await button(page, S3).click();
      await onScreen(page, "masters");
      assert.equal(await page.evaluate(() => history.length), length + 1, "no hidden services entry");
      assert.deepEqual(await listed(page), [[M2.id, false], [M3.id, false]]);
      assert.match(await page.locator("#masters-progress").innerText(), /0 з 1/);
      for (const goBack of [() => page.click("[data-screen=masters] [data-back]"), () => page.goBack()]) {
        if ((await screen(page)) === "profile") await button(page, S3).click();
        await onScreen(page, "masters");
        await goBack();
        await onScreen(page, "profile");
        assert.equal(await page.locator('[data-tab="2"]').getAttribute("aria-selected"), "true");
        assert.equal(await page.locator("#panel-2 details").nth(1).evaluate((d) => d.open), true);
        assert.equal(await focused(page), S3.id);
      }
      await page.goForward();
      await onScreen(page, "masters");
      assert.deepEqual(await listed(page), [[M2.id, false], [M3.id, false]]);
      await page.reload({ waitUntil: "load" });
      await onScreen(page, "profile");
    });
  });
  test("the bottom button then a row button drops the earlier services, masters, day and time", async () => {
    await onServices("wiz-row-0002", {}, async ({ page }) => {
      await pickServices(page, S1, S3);
      await page.click("#cta-services");
      await toggleMaster(page, M2);
      await clickAndLoadDays(page, "#cta-masters");
      await scheduleMaster(page, 1);
      await backToProfile(page, ["date", "masters", "services"]);
      await button(page, S3).click();
      await onScreen(page, "masters");
      assert.deepEqual(await listed(page), [[M2.id, false], [M3.id, false]]);
      assert.match(await page.locator("#masters-progress").innerText(), /0 з 1/);
      await toggleMaster(page, M2);
      await clickAndLoadDays(page, "#cta-masters");
      assert.equal(await page.locator("#cta-date").isDisabled(), true, "no day carried over");
    });
  });
  test("two rows while the script loads open one flow, for the first row", async () => {
    await onServices("wiz-row-0003", {}, async ({ page }) => {
      await page.locator("#panel-2 summary").nth(1).click(); // closed again: clicks are dispatched, not pointer taps
      await page.evaluate((ids) => ids.forEach((id) => document.querySelector(`#panel-2 [data-book-service="${id}"]`).click()), [S3.id, S1.id]);
      await onScreen(page, "masters");
      assert.deepEqual((await listed(page)).map((x) => x[0]), [M2.id, M3.id]);
      await page.goBack();
      await onScreen(page, "profile");
    });
  });
  test("a booking from the row button posts that service only", async () => {
    const slug = "wiz-row-0004";
    await onServices(slug, {}, async ({ page }) => {
      await button(page, S3).click();
      await onScreen(page, "masters");
      await toggleMaster(page, M3);
      await clickAndLoadDays(page, "#cta-masters");
      await scheduleMaster(page, 1);
      await page.click("#cta-time");
      await verifyOtp(page, "501112288");
      await page.click("#cta-confirm");
      await onScreen(page, "done");
      const posts = await mockLog((e) => e.method === "POST" && e.path.includes(`/${slug}/masters/`) && e.path.endsWith("/booking"));
      assert.equal(posts.length, 1);
      assert.ok(posts[0].path.includes(M3.id));
      assert.deepEqual(posts[0].body.masterServiceIds, [wizAssign(3, 3)]);
    });
  });
  test("no button for a service nobody performs, none shown without script, and a row tap does nothing", async () => {
    await onServices("wiz-row-0005", {}, async ({ page }) => {
      assert.equal(await page.locator("#panel-2 .stile").count(), 4);
      assert.equal(await page.locator("#panel-2 .sbook").count(), 3);
      assert.equal(await button(page, S4).count(), 0);
      await page.locator("#panel-2 .stile .info").nth(2).click();
      assert.equal(await screen(page), "profile");
      assert.equal(await page.locator('[data-tab="2"]').getAttribute("aria-selected"), "true");
    });
    const env = await salonPage(browser, "wiz-row-0006", { js: false });
    try {
      assert.equal(await env.page.locator(".sbook:visible").count(), 0);
    } finally {
      await env.context.close();
    }
  });
  test("long names and price ranges: no sideways scroll and 48 px targets at 320 and 360 px", async () => {
    for (const width of [320, 360]) {
      await onServices("wiz-massage-row" + width, { width }, async ({ page }) => {
        await page.evaluate(() => document.querySelectorAll("#panel-2 details").forEach((d) => (d.open = true)));
        await page.locator("#panel-2 .stile .name").first().evaluate((e) => (e.textContent = "Дуже довга назва послуги з доглядом та покриттям гель-лаком і дизайном нігтів"));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}px`);
        for (const b of await page.locator("#panel-2 .sbook").all()) {
          const r = await b.boundingBox();
          assert.ok(r.width >= 48 && r.height >= 48 && r.x + r.width <= width, JSON.stringify(r));
        }
      });
    }
  });
});

// Phase 100 regression: an icon whose export was removed still renders, as <path d="">, and the button is blank.
describe("book button icons are drawn", () => {
  const drawn = async (icons, what) => {
    // An inline <svg>, or a row icon: an empty box whose glyph is a CSS mask (`path` in its data: URI).
    const found = await icons.evaluateAll((els) =>
      Promise.all(
        els.map(async (el) => {
          const { width: w, height: h } = el.getBoundingClientRect();
          if (el.matches("svg")) return { d: [...el.querySelectorAll("path")].map((p) => p.getAttribute("d") ?? ""), w, h };
          const url = /url\("(.*)"\)/.exec(getComputedStyle(el).maskImage)?.[1] ?? "";
          const svg = url.startsWith("data:") ? decodeURIComponent(url) : url && (await (await fetch(url)).text());
          return { d: [/ d='([^']+)'/.exec(svg)?.[1] ?? ""], w, h };
        }),
      ),
    );
    assert.ok(found.length > 0, `${what}: no icon`);
    for (const i of found) assert.ok(i.d.length && i.d.every(Boolean) && i.w > 0 && i.h > 0, `${what}: blank icon ${JSON.stringify(i)}`);
  };
  const noEmptyPath = async (page) => assert.equal(await page.locator('svg path[d=""], svg path:not([d])').count(), 0, "a served icon has an empty path");

  test("master page: every service row's book button, and no empty path anywhere", async () => {
    await withServices(SLUG, {}, async ({ page }) => {
      await rowButton(page, CLASSIC).waitFor(); // the buttons are hidden until the script shows them
      await drawn(page.locator(".sbook:visible .icon"), "row book button");
      await drawn(page.locator(".stile:visible .dur .icon"), "row clock");
      await noEmptyPath(page);
    });
  });

  test("salon page: the main book button, and no empty path anywhere", async () => {
    const env = await bookPage(browser, "lavanda-1111", { path: "/book/s/lavanda-1111" });
    try {
      await drawn(env.page.locator("#book-cta svg:visible"), "salon book button");
      await noEmptyPath(env.page);
      noProblems(env);
    } finally {
      await env.context.close();
    }
  });
});

// A long list costs nothing per row at start-up: one delegated listener set on the page root, one shared glyph per icon.
describe("row buttons: one delegated listener set", () => {
  const counted = () => {
    window.__listeners = 0;
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (...args) {
      window.__listeners++;
      return add.apply(this, args);
    };
  };
  const salon = async (slug, opts, fn) => {
    const env = await bookPage(browser, slug, { path: `/book/s/${slug}`, ...opts });
    try {
      await env.page.waitForLoadState("networkidle");
      await fn(env);
      noProblems(env);
    } finally {
      await env.context.close();
    }
  };

  test("120 services add no listener over 3 services", async () => {
    const count = async (slug) => {
      let n;
      await salon(slug, { init: counted }, async ({ page }) => {
        await page.waitForSelector("[data-book-root][data-rows]");
        n = await page.evaluate(() => window.__listeners);
      });
      return n;
    };
    const [few, many] = [await count("lavanda-1111"), await count("salonmany-7106")];
    assert.ok(many - few <= 3, `${few} listeners on the small salon, ${many} with 120 services`);
  });

  for (const [how, intent] of [
    ["hover", (b) => b.hover()],
    ["keyboard focus", (b) => b.focus()],
    ["touch", (b) => b.dispatchEvent("touchstart")],
  ])
    test(`${how} on a row button loads the booking script; Enter or a click then opens that service`, async () => {
      await salon("salonmany-7106", {}, async ({ page }) => {
        const scripts = [];
        page.on("request", (r) => /\/_astro\/app\./.test(r.url()) && scripts.push(r.url()));
        await page.click('[data-tab="2"]');
        const button = page.getByRole("button", { name: bookName("Послуга 3"), exact: true });
        assert.equal(scripts.length, 0, "nothing before intent");
        const id = await button.getAttribute("data-book-service"); // read now: the profile is hidden once the flow is open
        const loaded = page.waitForResponse((r) => /\/_astro\/app\./.test(r.url()));
        await intent(button);
        await loaded;
        if (how === "keyboard focus") await page.keyboard.press("Enter");
        else await button.click();
        await onScreen(page, "masters"); // the profile is a data-screen too: only the step the button opens proves the flow is open
        const chosen = await pressed(page);
        assert.ok(chosen.length === 1 && chosen[0] === id, `chosen ${chosen} for ${id}`);
      });
    });

  test("the row glyphs in CSS are the app's own paths (lib/icons/materialPaths.ts)", () => {
    const read = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const [file, name] of [["schedule", "schedule"], ["event-available", "eventAvailable"]]) {
      const d = new RegExp(`export const ${name} = "([^"]+)"`).exec(read("lib/icons/materialPaths.ts"))[1];
      const uses = [...read(`assets/icons/${file}.svg`).matchAll(/ d='([^']+)'/g)].map((m) => m[1]);
      assert.deepEqual(uses, [d], `${file}: ${name}`);
    }
  });
});
