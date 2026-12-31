// Phase 025 (browser, mock backend): the compact confirm and done screens fit an iPhone 15 Safari viewport (393 x 660 visible), and their pieces
// are what the design says: merged card, no client row, 2-row comment, sticky CTA; centred success header, one details card, centred calendar link,
// no cancel text / button; exact picker copy.
// Phase 104 part 0 (GST-134): small check mark beside the heading; a two-master salon checkout fits 360x740; the other screens keep their spacing. Heights are measured in the real layout, never inferred.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { launch } from "./helpers/browser.mjs";
import { bookPage, driveTo, shot } from "./helpers/book.mjs";
import { salonPage, toConfirm as salonConfirm } from "./helpers/salon.mjs";
import { open as openBare, mockCancelApi } from "./helpers/browser.mjs";
import { BASE, SHORT_TOKEN, TOKEN } from "./helpers/env.mjs";

const W = 393;
const H = 660;
let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const open = (slug) => bookPage(browser, slug, { width: W, height: H, hasTouch: true, isMobile: true });
async function toConfirm(env, name) {
  await driveTo(env.page, "confirm", { contact: { name } });
  await env.page.locator("[data-screen=confirm]:not([hidden]) #confirm-card").waitFor();
}
async function toDone(env) {
  await env.page.click("#cta-confirm");
  await env.page.waitForSelector("#done-card", { state: "visible" });
}
/** Height of everything on the done screen (top of the first element to the bottom of the last), px. */
const doneHeight = (page) =>
  page.evaluate(() => {
    const s = document.querySelector("[data-screen=done]");
    const kids = [...s.querySelectorAll(".hero, .sumcard, .calwrap, #done-reminders:not([hidden])")];
    const top = Math.min(...kids.map((k) => k.getBoundingClientRect().top));
    const bottom = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom));
    return { height: bottom - top, scroll: s.querySelector(".body").scrollHeight, client: s.querySelector(".body").clientHeight };
  });

describe("confirm @393x660", () => {
  test("merged card, no client row, 2-row 16 px comment, no counter, CTA pinned to the bottom of the viewport", async () => {
    const env = await open("tgdone-3131");
    try {
      await toConfirm(env, "Компакт");
      const p = env.page;
      assert.equal(await p.locator("[data-screen=confirm] .sumcard").count(), 1, "ONE merged card");
      assert.equal(await p.locator("#c-name, #c-phone, #counter").count(), 0);
      const ta = p.locator("#comment");
      assert.equal(await ta.getAttribute("rows"), "2");
      assert.equal(await ta.evaluate((e) => getComputedStyle(e).fontSize), "16px");
      const card = await p.locator("[data-screen=confirm] .sumcard").boundingBox();
      const txt = (await p.locator("[data-screen=confirm] .sumcard").innerText()).replace(/\s+/g, " ");
      for (const label of ["Коли", "Адреса", "Разом"]) assert.ok(txt.includes(label), `${label} in ${txt}`);
      const cta = await p.locator("#cta-confirm").boundingBox();
      assert.ok(cta.y + cta.height <= H + 0.5 && cta.y + cta.height >= H - 24, `CTA bottom ${cta.y + cta.height} sits at the viewport bottom (${H})`);
      const area = await ta.boundingBox();
      assert.ok(area.y + area.height <= cta.y, "the comment is above the CTA, nothing needs a scroll to reach the button");
      assert.ok(card.y + card.height < cta.y, "card above the CTA");
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
      assert.deepEqual(env.problems.filter((x) => !/status of (409|401|429|503|400)/.test(x)), []);
    } finally {
      await env.context.close();
    }
  });
});

describe("done @393x660", () => {
  test("SMS picker: centred success header, one details card, centred calendar link, no cancel; the whole screen is <= 444 px", async () => {
    const env = await open("tgdone-3131");
    try {
      const p = env.page;
      await toConfirm(env, "Компакт");
      await toDone(env);
      await p.locator("#done-reminders").waitFor({ state: "visible" });
      assert.equal(await p.locator("[data-screen=done] .sumcard").count(), 1, "one details card");
      assert.equal(await p.locator("#done-cancel, [data-done-cancel], [data-screen=done] a[href*='/book/cancel']").count(), 0);
      const done = (await p.locator("[data-screen=done]").innerText()).replace(/\s+/g, " ");
      assert.equal(/Скасувати|не пізніше ніж за 2 години/.test(done), false, done);
      await settled(p);
      const disc = await p.locator("[data-screen=done] .hero .disc").boundingBox();
      assert.ok(Math.abs(disc.width - 32) <= 1 && Math.abs(disc.height - 32) <= 1, `disc ${disc.width}x${disc.height}`);
      const h2 = await p.locator("[data-screen=done] h2").boundingBox();
      const cal = await p.locator("[data-screen=done] .calwrap").boundingBox();
      assert.ok(Math.abs(disc.y + disc.height / 2 - (h2.y + h2.height / 2)) <= 1, "disc and heading on one line");
      assert.ok(disc.x + disc.width < h2.x, "disc left of the heading");
      const pair = (disc.x + h2.x + h2.width) / 2;
      assert.ok(Math.abs(pair - W / 2) <= 2, `the disc + heading pair is centred: ${pair}`);
      for (const [name, b] of [["calendar chooser", cal]]) assert.ok(Math.abs(b.x + b.width / 2 - W / 2) <= 2, `${name} centred: ${b.x + b.width / 2}`);
      const btns = await p.locator("[data-screen=done] .calbtn").evaluateAll((as) => as.map((a) => a.getBoundingClientRect().toJSON()));
      assert.equal(btns.length, 2);
      assert.ok(Math.abs(btns[0].y - btns[1].y) < 1 && Math.abs(btns[0].width - btns[1].width) < 1, "both calendar buttons on ONE row, equal width");
      assert.ok(Math.abs((btns[0].x + btns[1].x + btns[1].width) / 2 - W / 2) <= 2, "the pair is centred");
      if (process.env.CAL_SHOT) await p.locator("#done-card").screenshot({ path: process.env.CAL_SHOT });
      assert.equal(await p.locator("[data-screen=done] h2").evaluate((e) => Math.round(parseFloat(getComputedStyle(e).fontSize))), 21);
      const m = await doneHeight(p);
      console.log("done SMS height:", Math.round(m.height));
      assert.ok(m.height <= 444, `SMS done ${m.height} px > 444`);
      assert.ok(m.scroll <= m.client + 1 || m.height <= H, "fits the viewport");
      assert.equal(await p.locator("[data-r-connect]").isVisible(), false);
    } finally {
      await env.context.close();
    }
  });

  test("Telegram picker selected: the screen is <= 498 px (hard limit 660), Connect button is 48 px high and only now visible", async () => {
    const env = await open("tgdone-3131");
    try {
      const p = env.page;
      await toConfirm(env, "Компакт");
      await toDone(env);
      await p.locator("#done-reminders").waitFor({ state: "visible" });
      const sms = (await doneHeight(p)).height;
      await p.locator("#done-reminders input[value=telegram]").check({ force: true });
      await p.locator("[data-r-connect]").waitFor({ state: "visible" });
      const connect = await p.locator("[data-r-connect]").boundingBox();
      assert.ok(Math.abs(connect.height - 48) <= 1, `connect ${connect.height}`);
      const m = await doneHeight(p);
      console.log("done Telegram height:", Math.round(m.height), "(SMS", Math.round(sms) + ")");
      assert.ok(m.height <= 498, `Telegram done ${m.height} px > 498`);
      assert.ok(m.height <= H, "hard limit 660");
      // Growth is accepted by design (the picker is the last element; nothing below moves): no reserved Connect slot is asserted.
      assert.ok(m.height >= sms, "Telegram state is never shorter than SMS");
    } finally {
      await env.context.close();
    }
  });
});

describe("picker copy @393", () => {
  test("heading, SMS and Telegram descriptions are exact; the dropped sentence is gone; descriptions share one grid cell", async () => {
    const env = await open("tgdone-3131");
    try {
      const p = env.page;
      await toConfirm(env, "Компакт");
      await toDone(env);
      await p.locator("#done-reminders").waitFor({ state: "visible" });
      assert.equal((await p.locator("#reminders-h").innerText()).trim(), "Куди надсилати нагадування про записи?");
      const labels = await p.locator("#done-reminders .seg label").allInnerTexts();
      assert.deepEqual(labels.map((x) => x.trim()), ["SMS", "Telegram"]);
      const sms = p.locator("[data-r-desc=sms]");
      const tg = p.locator("[data-r-desc=telegram]");
      assert.equal((await sms.innerText()).trim(), "Нагадування прийдуть в SMS на номер, який ви вказали.");
      assert.equal(await tg.evaluate((e) => e.hasAttribute("data-off")), true);
      const before = await p.locator("#reminders-desc").boundingBox();
      await p.locator("#done-reminders input[value=telegram]").check({ force: true });
      assert.equal((await tg.innerText()).trim(), "Відкриється бот Beautica: «Почати» → «Поділитися номером».");
      assert.equal(await sms.evaluate((e) => e.hasAttribute("data-off")), true);
      const after = await p.locator("#reminders-desc").boundingBox();
      assert.ok(Math.abs(after.height - before.height) <= 1 || after.height >= before.height, "stacked descriptions: the block never shrinks when switching");
      assert.equal((await p.locator("#done-reminders").innerText()).includes("Код і підтвердження"), false);
      assert.equal(await p.locator("#done-reminders .seg").getAttribute("role"), "group");
      assert.equal(await p.locator("#done-reminders .seg input[type=radio][name=reminder-channel]").count(), 2);
    } finally {
      await env.context.close();
    }
  });
});

// ---- Phase 104 part 0 (GST-134) ----
/** Waits until the reveal animations are over: a box measured mid-slide is off by the translate. */
const settled = (page) => page.waitForFunction(() => document.fonts.status === "loaded" && document.getAnimations().every((a) => a.effect.getComputedTiming().iterations === Infinity || a.playState === "finished"));

describe("salon done @360x740: two masters, one service each, fits without scrolling", () => {
  for (const [name, slug, phone, card, attached] of [
    ["guest with the SMS card", "wiz-tg-fit-0104", "501040001", true, false],
    ["guest without a card", "wiz-fit-0104", "501040002", false, false],
    ["account without a card", "wiz-attm2-fit-0104", "501040003", false, true],
  ]) {
    test(name, async () => {
      const env = await salonPage(browser, slug, { width: 360, height: 740, hasTouch: true, isMobile: true });
      try {
        const p = env.page;
        await salonConfirm(p, phone);
        await p.click("#cta-confirm");
        await p.locator("#done-list [data-done]").nth(2).waitFor({ state: "visible" });
        if (card) await p.locator("#done-reminders [data-r-choice]").waitFor({ state: "visible" });
        assert.equal(await p.locator("#done-reminders").isVisible(), card, "reminder card");
        assert.equal(await p.locator("#done-attached").isVisible(), attached, "account line");
        await settled(p);
        await shot(p, `done-salon-${attached ? "account" : "guest"}${card ? "-sms" : ""}`);
        const m = await p.evaluate(() => {
          const s = document.querySelector("[data-screen=done]");
          const body = s.querySelector(".body");
          const last = [...s.querySelectorAll(".sumcard, #done-reminders:not([hidden]) .neu-card")].at(-1);
          return { content: s.querySelector(".pad-h").getBoundingClientRect().height, scroll: body.scrollHeight, client: body.clientHeight, page: document.documentElement.scrollHeight, inner: innerHeight, bottom: last.getBoundingClientRect().bottom };
        });
        console.log(`salon done (${name}):`, JSON.stringify(m));
        assert.ok(m.page <= m.inner, `page scrolls: ${m.page} > ${m.inner}`);
        assert.ok(m.scroll <= m.client && m.scroll <= 740, `.body scrolls: ${m.scroll} > ${Math.min(m.client, 740)}`);
        assert.ok(m.bottom <= 740, `last card ends at ${m.bottom}`);
        const icon = await p.locator("[data-screen=done] .hero .disc svg").boundingBox();
        assert.ok(icon.width > 0 && icon.height > 0 && icon.width < 32, "the check mark is painted inside the disc");
      } finally {
        await env.context.close();
      }
    });
  }
});

describe("master done @360x740", () => {
  for (const [name, slug] of [["guest", "tgdone-3131"], ["account", "attached-7171"]]) {
    test(`${name}: no scrolling`, async () => {
      const env = await bookPage(browser, slug, { width: 360, height: 740, hasTouch: true, isMobile: true });
      try {
        await toConfirm(env, "Компакт");
        await toDone(env);
        await settled(env.page);
        await shot(env.page, `done-master-${name}`);
        const m = await env.page.locator("[data-screen=done] .body").evaluate((b) => ({ content: b.firstElementChild.getBoundingClientRect().height, scroll: b.scrollHeight, client: b.clientHeight }));
        console.log(`master done (${name}):`, JSON.stringify(m));
        assert.ok(m.scroll <= 740, `.body scrolls: ${m.scroll}`);
      } finally {
        await env.context.close();
      }
    });
  }
});

// The done rules are scoped to [data-screen="done"]: the screens that load the same CSS keep the heights measured on dev (e95ba8a), ±1 px.
const DEV = { confirm: 282, cancel: 220, cancelN1: 220, review: 616 };
const same = (key, h) => {
  console.log(`scope ${key}:`, h);
  assert.ok(Math.abs(h - DEV[key]) <= 1, `${key}: ${h} px, dev ${DEV[key]} px`);
};
const height = async (page, selector) => (await settled(page), Math.round((await page.locator(selector).boundingBox()).height));

describe("scope: other screens keep their height", () => {
  test("confirm card", async () => {
    const env = await open("tgdone-3131");
    try {
      await toConfirm(env, "Компакт");
      same("confirm", await height(env.page, "[data-screen=confirm] .sumcard"));
    } finally {
      await env.context.close();
    }
  });
  for (const [key, path] of [["cancel", `/book/cancel/${TOKEN}`], ["cancelN1", `/c/${SHORT_TOKEN}?n=1`]]) {
    test(`cancel page ${key}`, async () => {
      const env = await openBare(browser, { width: 360, height: 800 });
      await mockCancelApi(env.context, { get: () => ({ status: 200, json: { masterName: "Олена Коваль", serviceName: "Манікюр з покриттям", startsAt: "2030-03-05T10:00:00Z", cancellable: true, windowClosesAt: "2030-03-05T08:00:00Z" } }) });
      try {
        await env.page.goto(BASE + path, { waitUntil: "networkidle" });
        await env.page.locator("#st-confirm").waitFor({ state: "visible" });
        same(key, await height(env.page, "#st-confirm"));
      } finally {
        await env.context.close();
      }
    });
  }
  test("review page", async () => {
    const env = await bookPage(browser, "", { path: "/r/rvopen-test-00000104", clock: false, width: 360, height: 800 });
    try {
      await env.page.waitForSelector("[data-screen=form]:not([hidden]) [data-svc]");
      same("review", await height(env.page, "[data-review-root] [data-screen=form] .body > :first-child"));
    } finally {
      await env.context.close();
    }
  });
});
