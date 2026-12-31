// Phase 100: the one-line bottom card of the services / date / time steps (master and salon links), in a real browser against the mock backend.
// The browser clock is TEST_NOW (10 March 2026): March has 6 week rows, April 5.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { launch } from "./helpers/browser.mjs";
import { BASE, MOCK_API, ROOT, requireBase, uk } from "./helpers/env.mjs";
import { bookPage, fillContact, pickableDay, SVC_ID } from "./helpers/book.mjs";
import { salonPage, pickServices, toggleMaster, clickAndLoadDays, scheduleMaster, pickDay, M1, M2, S2, S3 } from "./helpers/salon.mjs";
import { SVC } from "./helpers/mock-api.mjs";
import { formatDuration, formatPriceFrom, pluralServices } from "../src/lib/booking/format.ts";

requireBase();
const S = uk.book.services;
const THREE = [SVC_ID.classic, SVC_ID.gel, SVC_ID.pedi];
const ALL = Object.values(SVC_ID); // four services: the open list scrolls on every step
const picked = SVC.filter((s) => THREE.includes(s.id));
const PRICE = formatPriceFrom(picked.reduce((a, s) => a + s.priceFrom, 0));
const LENGTH = formatDuration(picked.reduce((a, s) => a + s.durationMinutes, 0));
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

let browser;
before(async () => (browser = await launch()));
after(async () => browser?.close());

const squash = (s) => s.replace(/\s+/g, " ").trim();
const parts = (page, step) => {
  const card = page.locator(`[data-sb="${step}"]`);
  return { card, sum: card.locator(".sum"), panel: card.locator(".panel"), list: card.locator(".sel-list"), cta: page.locator(`#cta-${step}`) };
};
/** Every running finite animation is over: boxes and colours are final. */
const settled = (page) => page.waitForFunction(() => document.fonts.status === "loaded" && document.getAnimations().every((a) => a.effect.getComputedTiming().iterations === Infinity || a.playState === "finished"));
const box = async (loc) => loc.evaluate((e) => e.getBoundingClientRect().toJSON());
const isOpen = async (page, step) => {
  const p = parts(page, step);
  const open = await p.panel.isVisible();
  assert.equal(await p.sum.getAttribute("aria-expanded"), String(open), "aria-expanded follows the list");
  return open;
};
const focused = (loc) => loc.evaluate((e) => e === document.activeElement);

async function toServices(page, ids = THREE) {
  await page.click("#book-cta");
  for (const id of ids) await page.click(`#svc-list [data-id="${id}"]`);
}
async function toDate(page, ids) {
  await toServices(page, ids);
  await page.click("#cta-services");
}
async function toTime(page) {
  await toDate(page);
  await page.click(`[data-day="${await pickableDay(page)}"]`);
  await page.click("#cta-date");
  await page.waitForSelector("#slots .slot");
}
async function withPage(opts, fn) {
  const env = await bookPage(browser, "oksana-ab12", opts);
  try {
    await fn(env.page, env);
    assert.deepEqual(env.problems, [], "no console / page errors");
  } finally {
    await env.context.close();
  }
}

describe("closed card", () => {
  for (const [width, height] of [[360, 640], [390, 664]]) {
    test(`date step ${width}x${height}: March and April do not scroll, the card is at most 62 px`, async () => {
      await withPage({ width, height }, async (page) => {
        await toDate(page);
        for (const month of ["March", "April"]) {
          if (month === "April") await page.click("#next");
          await page.locator(`[data-day^="2026-0${month === "March" ? 3 : 4}-"]`).first().waitFor();
          await settled(page);
          assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, `${month}: page scroll`);
          const { height: h } = await box(parts(page, "date").card);
          assert.ok(h <= 62, `${month}: card is ${h} px`);
        }
        const line = squash(await parts(page, "date").sum.innerText());
        assert.equal(line, squash(`${S.shelfTitle}: ${PRICE} ${pluralServices(3)}, ${LENGTH}`), "price, then number and duration");
      });
    });
  }

  test("services, date and time steps: the button's shadow is not cut by the bottom of the window", async () => {
    await withPage({ width: 390, height: 664 }, async (page) => {
      const whole = async (step) => {
        await page.mouse.move(0, 0); // no hover lift: the box is the resting one
        await settled(page);
        const cta = parts(page, step).cta;
        assert.equal(await cta.isEnabled(), true, `${step}: the button is enabled`);
        const { shadow, gap } = await cta.evaluate((e) => ({ shadow: getComputedStyle(e, "::before").boxShadow, gap: innerHeight - e.getBoundingClientRect().bottom }));
        // Computed layers are «colour x y blur spread»: a layer reaches y + blur + spread below the button.
        const reach = shadow.split(/,(?![^(]*\))/).map((layer) => layer.match(/-?[\d.]+px/g)?.map(parseFloat)).filter(Boolean).map(([, y, blur, spread]) => y + blur + spread);
        assert.ok(reach.length > 0, `${step}: the button has a shadow (${shadow})`);
        assert.ok(Math.max(...reach) <= gap + 0.5, `${step}: the shadow reaches ${Math.max(...reach)} px, the window ends ${gap} px below the button`);
      };
      await toServices(page);
      await whole("services");
      await page.click("#cta-services");
      await page.click(`[data-day="${await pickableDay(page)}"]`);
      await whole("date");
      await page.click("#cta-date");
      await page.locator("#slots .slot").first().click();
      await whole("time");
    });
  });

  test("opening the list moves nothing, its bottom meets the card; the summary button closes it", async () => {
    await withPage({ height: 640 }, async (page) => {
      await toDate(page);
      await page.mouse.move(0, 0); // the pointer still rests where «Далі» was: its hover lift is not a move
      await settled(page);
      const p = parts(page, "date");
      const snapshot = async () => ({ card: await box(p.card), day: await box(page.locator(".dbtn").first()), cta: await box(p.cta), scroll: await page.evaluate(() => [scrollY, document.documentElement.scrollHeight]) });
      const before = await snapshot();
      await p.sum.click();
      assert.equal(await isOpen(page, "date"), true);
      await settled(page);
      assert.deepEqual(await snapshot(), before, "nothing moved");
      assert.ok(Math.abs((await box(p.panel)).bottom - before.card.top) <= 1, "the list stands on the card");
      assert.equal(await p.list.locator(".sel-entry").count(), 3);
      assert.equal(squash(await p.panel.locator(".total").innerText()), squash(`${S.total} ${LENGTH} ${PRICE}`));
      await p.sum.click();
      assert.equal(await isOpen(page, "date"), false);
    });
  });

  for (const [width, scale] of [[360, 1], [320, 1], [320, 1.3]]) {
    test(`time step ${width} px, text x${scale}: the whole date and time stay readable, nothing overlaps`, async () => {
      await withPage({ width, height: 640 }, async (page) => {
        await toTime(page);
        if (scale !== 1) {
          // The sizes are px tokens: a larger root font size changes nothing, so the tokens themselves are scaled.
          const names = [...new Set(readFileSync(join(ROOT, "src/styles/tokens.css"), "utf8").match(/--vt-fs-[\w-]+(?=:)/g))];
          await page.evaluate(([list, k]) => {
            const root = document.documentElement;
            const values = list.map((n) => [n, parseFloat(getComputedStyle(root).getPropertyValue(n))]);
            for (const [n, v] of values) root.style.setProperty(n, `${v * k}px`);
          }, [names, scale]);
        }
        await settled(page);
        const p = parts(page, "time");
        const closed = await box(p.card);
        await page.locator("#slots .slot").nth(2).click();
        await settled(page);
        const line = squash(await p.sum.innerText());
        assert.match(line, /\d{2}:\d{2}–\d{2}:\d{2}$/, "the chosen time replaces the services row");
        assert.ok(line.includes(uk.book.time.booking) && !line.includes(pluralServices(3)), line);
        if (width === 360) assert.equal((await box(p.card)).height, closed.height, "the card height stays the same");
        const geo = await p.sum.evaluate((sum) => {
          const l2 = sum.querySelector(".l2");
          const range = l2.querySelector(".t");
          return { cut: [sum, l2].map((e) => e.scrollWidth - e.clientWidth), overflow: getComputedStyle(l2).textOverflow, rangeLines: range.getClientRects().length, range: range.getBoundingClientRect().toJSON(), sum: sum.getBoundingClientRect().toJSON(), page: document.documentElement.scrollWidth - innerWidth };
        });
        assert.ok(geo.cut.every((d) => d <= 0), `text is cut off: ${geo.cut}`);
        assert.equal(geo.overflow, "clip", "no ellipsis on the second row");
        assert.equal(geo.rangeLines, 1, "the time range is on one line");
        assert.ok(geo.range.left >= geo.sum.left && geo.range.right <= geo.sum.right + 0.5 && geo.sum.right <= width, "the range is inside the card and the window");
        assert.ok(geo.page <= 0, "no horizontal scroll");
        const [sum, cta] = [await box(p.sum), await box(p.cta)];
        assert.ok(sum.right <= cta.left || sum.bottom <= cta.top + 0.5, "summary and button never overlap");
        if (scale === 1.3) {
          assert.ok(cta.top >= sum.bottom - 0.5, "the button is below");
          const inner = await p.card.evaluate((e) => e.clientWidth - parseFloat(getComputedStyle(e).paddingLeft) - parseFloat(getComputedStyle(e).paddingRight));
          assert.ok(Math.abs(cta.width - inner) <= 1, `the button is full width: ${cta.width} of ${inner}`);
        }
      });
    });
  }
});

describe("open list: closing and focus", () => {
  test("«Далі», Back and Forward each arrive with the list closed", async () => {
    await withPage({}, async (page) => {
      await toDate(page);
      await page.click(`[data-day="${await pickableDay(page)}"]`);
      await parts(page, "date").sum.click();
      await page.click("#cta-date");
      await page.waitForSelector("#slots .slot");
      assert.equal(await isOpen(page, "time"), false, "after «Далі»");
      await parts(page, "time").sum.click();
      await page.goBack();
      await page.waitForSelector("[data-screen=date]:not([hidden])");
      assert.equal(await isOpen(page, "date"), false, "after Back");
      await parts(page, "date").sum.click();
      await page.goForward();
      await page.waitForSelector("[data-screen=time]:not([hidden])");
      assert.equal(await isOpen(page, "time"), false, "after Forward");
    });
  });

  test("salon: the next master's date page starts closed, also after a two-step Back to the same step", async () => {
    const env = await salonPage(browser, "wiz-bbc-next");
    const { page } = env;
    try {
      await pickServices(page, S2, S3);
      await page.click("#cta-services");
      await toggleMaster(page, M1);
      await toggleMaster(page, M2);
      await clickAndLoadDays(page, "#cta-masters");
      await scheduleMaster(page);
      await parts(page, "time").sum.click();
      await page.click("#cta-time");
      await page.waitForSelector("[data-screen=date]:not([hidden])");
      assert.equal(await isOpen(page, "date"), false, "next master");
      // Safari does not focus a tapped button: the step heading keeps the focus, so returning to the SAME step raises no focusin. Only the reset closes the list.
      assert.equal(await focused(page.locator("[data-screen=date] [data-step-heading]")), true);
      await parts(page, "date").sum.evaluate((b) => b.click());
      assert.equal(await isOpen(page, "date"), true);
      const master = () => page.evaluate(() => history.state.mi);
      assert.equal(await master(), 1);
      await page.evaluate(() => history.go(-2));
      await page.waitForFunction(() => history.state.mi === 0);
      await page.waitForSelector("[data-screen=date]:not([hidden])");
      assert.equal(await isOpen(page, "date"), false, "two steps back");
      assert.deepEqual(env.problems, []);
    } finally {
      await env.context.close();
    }
  });

  test("keyboard: Enter opens and keeps the focus, Tab goes list then button, Shift+Tab out of the card closes", async () => {
    await withPage({ height: 640 }, async (page) => {
      await toDate(page, ALL);
      await page.click(`[data-day="${await pickableDay(page)}"]`);
      const p = parts(page, "date");
      await p.sum.focus();
      await page.keyboard.press("Enter");
      assert.equal(await isOpen(page, "date"), true);
      assert.equal(await focused(p.sum), true, "focus stays on the summary");
      await page.keyboard.press("Tab");
      assert.equal(await focused(p.list), true, "then the list");
      await page.keyboard.press("Tab");
      assert.equal(await focused(p.cta), true, "then the main button");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await isOpen(page, "date"), true, "still open inside the card");
      await page.keyboard.press("Shift+Tab");
      assert.equal(await p.card.evaluate((e) => e.contains(document.activeElement)), false);
      assert.equal(await isOpen(page, "date"), false);
    });
  });

  test("a tap inside keeps it open; one tap on a day picks it and closes; a tap on empty space closes", async () => {
    await withPage({}, async (page) => {
      await toDate(page);
      const p = parts(page, "date");
      await p.sum.click();
      await p.panel.locator(".sel-entry .t-strong").first().click();
      await p.panel.locator(".total").click();
      assert.equal(await isOpen(page, "date"), true, "taps inside");
      const day = await pickableDay(page);
      await page.click(`[data-day="${day}"]`);
      assert.equal(await page.locator(`[data-day="${day}"]`).getAttribute("aria-pressed"), "true", "the tap did its job");
      assert.equal(await isOpen(page, "date"), false);
      await p.sum.click();
      await page.click("#month"); // not focusable: only pointerdown reaches the page
      assert.equal(await isOpen(page, "date"), false, "empty space");
    });
  });

  test("services step: removing keeps the list open and focuses the summary; the last removal closes it and focuses the heading", async () => {
    await withPage({}, async (page) => {
      await toServices(page, [SVC_ID.classic, SVC_ID.gel]);
      const p = parts(page, "services");
      const remove = () => p.list.getByRole("button").first().click();
      await p.sum.click();
      await remove();
      assert.equal(await isOpen(page, "services"), true);
      assert.equal(await focused(p.sum), true, "focus on the summary button");
      await remove();
      assert.equal(await p.panel.count(), 0);
      assert.equal(squash(await p.card.locator(".prompt").innerText()), S.chooseAtLeast);
      assert.equal(await p.cta.isDisabled(), true);
      assert.equal(await focused(page.locator("[data-screen=services] [data-step-heading]")), true, "focus on the heading");
      await page.click(`#svc-list [data-id="${SVC_ID.gel}"]`);
      assert.equal(await isOpen(page, "services"), false, "the next pick leaves it closed");
    });
  });

  test("the bookable-days answer arrives while the list is open: list and focus stay", async () => {
    await withPage({}, async (page, env) => {
      let release;
      const gate = new Promise((r) => (release = r));
      await env.context.route(`${MOCK_API}/api/v1/book/oksana-ab12/bookable-days*`, async (route) => {
        await gate;
        await route.fallback();
      });
      await toDate(page);
      const p = parts(page, "date");
      await p.sum.click();
      assert.equal(await focused(p.sum), true);
      const sunday = page.locator('[data-day="2026-03-15"]');
      assert.equal(await sunday.isEnabled(), true, "not answered yet");
      release();
      await page.waitForFunction(() => document.querySelector('[data-day="2026-03-15"]').disabled);
      assert.equal(await isOpen(page, "date"), true);
      assert.equal(await focused(p.sum), true);
    });
  });
});

describe("open list: accessibility, small windows, contrast, salon", () => {
  for (const step of ["services", "date"]) {
    test(`axe finds nothing with the list open on the ${step} step`, async () => {
      await withPage({ height: 640 }, async (page) => {
        await (step === "services" ? toServices(page, ALL) : toDate(page, ALL));
        const p = parts(page, step);
        await p.sum.click();
        assert.ok(await p.list.evaluate((e) => e.scrollHeight > e.clientHeight), "the list scrolls");
        // Chromium makes any scroller focusable by itself, Safari does not: the attributes are asserted, not only the behaviour.
        const attrs = await p.list.evaluate((e) => [e.getAttribute("tabindex"), e.getAttribute("role"), e.getAttribute("aria-label")]);
        assert.deepEqual(attrs, ["0", "group", S.shelfTitle]);
        await settled(page);
        await page.evaluate(AXE);
        const r = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
        assert.deepEqual(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`), []);
      });
    });
  }

  for (const [width, height] of [[640, 360], [320, 180]]) {
    test(`${width}x${height}: the top of the open list stays inside the window`, async () => {
      await withPage({}, async (page) => {
        await toDate(page, ALL);
        await page.setViewportSize({ width, height });
        const p = parts(page, "date");
        await p.sum.click();
        await settled(page);
        const { top } = await box(p.panel);
        assert.ok(top >= -0.5, `panel top ${top}`);
      });
    });
  }

  // The label of each step's button stands at its own place on the gradient; the longest («time») reaches furthest into the light end.
  for (const [step, key] of [["services", uk.book.next], ["date", uk.book.next], ["time", uk.book.time.cta]]) {
    test(`${step} step: the button's label has at least 4.5:1 against the background beside it`, async () => {
    await withPage({}, async (page) => {
      if (step === "services") await toServices(page);
      if (step === "date") {
        await toDate(page);
        await page.click(`[data-day="${await pickableDay(page)}"]`);
      }
      if (step === "time") {
        await toTime(page);
        await page.locator("#slots .slot").nth(2).click();
      }
      await page.mouse.move(0, 0);
      await settled(page);
      const cta = parts(page, step).cta;
      const label = await cta.evaluate((b, text) => {
        const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walk.nextNode()) && !node.textContent.includes(text));
        const range = document.createRange();
        range.selectNodeContents(node);
        const [r, o] = [range.getBoundingClientRect(), b.getBoundingClientRect()];
        return { x: r.left - o.left, y: r.top - o.top, h: r.height, color: getComputedStyle(node.parentElement).color };
      }, key);
      const { data, info } = await sharp(await cta.screenshot({ scale: "css" })).raw().toBuffer({ resolveWithObject: true });
      const lum = (rgb) => rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
      const fg = lum(label.color.match(/[\d.]+/g).slice(0, 3).map(Number));
      const x = Math.floor(label.x) - 3;
      const ratios = [0.25, 0.5, 0.75].map((f) => {
        const i = (Math.round(label.y + label.h * f) * info.width + x) * info.channels;
        const bg = lum([...data.subarray(i, i + 3)]);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
      assert.ok(Math.min(...ratios) >= 4.5, `contrast ${ratios.map((r) => r.toFixed(2))}`);
    });
  });
  }

  test("salon services step shows no price; the profile and masters cards keep the full-width button", async () => {
    const env = await salonPage(browser, "wiz-bbc-price");
    const { page } = env;
    const fullWidth = async (screen) => {
      const card = page.locator(`${screen} .shelf`);
      const [w, inner] = await card.evaluate((e) => [e.querySelector(".cta").getBoundingClientRect().width, e.clientWidth - parseFloat(getComputedStyle(e).paddingLeft) - parseFloat(getComputedStyle(e).paddingRight)]);
      assert.ok(Math.abs(w - inner) <= 1, `${screen}: button ${w} of ${inner}`);
    };
    try {
      await fullWidth("[data-screen=profile]");
      await pickServices(page, S2, S3);
      const p = parts(page, "services");
      const length = formatDuration(S2.min + S3.min);
      assert.equal(squash(await p.sum.innerText()), squash(`${S.shelfTitle}: ${pluralServices(2)} ${length}`));
      await p.sum.click();
      assert.equal(squash(await p.panel.locator(".total").innerText()), squash(`${S.total} ${length}`));
      await p.sum.click();
      await page.click("#cta-services");
      await fullWidth("[data-screen=masters]");
    } finally {
      await env.context.close();
    }
  });

  test("a service named like markup is shown as literal text and creates no element", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    await withPage({}, async (page, env) => {
      const dialogs = [];
      page.on("dialog", (d) => (dialogs.push(d.message()), d.dismiss()));
      // The page is rendered by the Worker: the name is swapped (HTML-escaped, as the Worker would) in the document on its way to the browser.
      await env.context.route(`${BASE}/book/oksana-ab12`, async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, body: (await res.text()).replaceAll(picked[0].name, "&lt;img src=x onerror=alert(1)&gt;") });
      });
      await page.reload();
      await page.waitForSelector("[data-tabs][role=tablist]", { state: "attached" });
      await toServices(page, [SVC_ID.classic]);
      const p = parts(page, "services");
      await p.sum.click();
      assert.equal(await p.panel.locator(".sel-entry .t-strong").innerText(), evil);
      assert.equal(await p.panel.locator("img").count(), 0);
      assert.deepEqual(dialogs, []);
    });
  });
});

describe("safe-area insets (rounded corners, home indicator)", () => {
  const PORTRAIT = { width: 402, height: 874, insets: { top: 0, right: 0, bottom: 34, left: 0 } };
  const LANDSCAPE = { width: 874, height: 402, insets: { top: 0, right: 62, bottom: 21, left: 62 } };
  const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
  const setInsets = async (page, insets) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
  };
  /** The bar reaches the physical bottom edge; its button is above the bottom inset and inside the side insets. */
  const clear = async (page, bar, button, { width, height, insets }, what) => {
    // Chromium applies the emulated insets whatever the meta says; iOS gives 0 without viewport-fit=cover, so the meta is asserted.
    assert.match(await page.getAttribute('meta[name="viewport"]', "content"), /viewport-fit=cover/, `${what}: viewport meta`);
    await page.mouse.move(0, 0);
    await settled(page);
    const [b, c] = [await box(page.locator(bar)), await box(page.locator(button))];
    assert.ok(Math.abs(b.bottom - height) <= 0.5, `${what}: the bar ends at ${b.bottom} of ${height}`);
    assert.ok(c.bottom <= height - insets.bottom + 0.5, `${what}: button bottom ${c.bottom}, limit ${height - insets.bottom}`);
    assert.ok(c.left >= insets.left && c.right <= width - insets.right, `${what}: button ${c.left}..${c.right} of ${width}`);
    assert.ok(c.width > 0 && c.height > 0, `${what}: button is visible`);
  };

  for (const [name, screen] of [["portrait", PORTRAIT], ["landscape", LANDSCAPE]]) {
    test(`master link, ${name}: the button of every bar stays clear`, async () => {
      await withPage({ width: screen.width, height: screen.height }, async (page) => {
        await setInsets(page, screen.insets);
        await clear(page, "[data-screen=profile] .shelf", "#book-cta", screen, "profile .shelf");
        await toServices(page);
        await clear(page, '[data-sb="services"]', "#cta-services", screen, ".shelf.slim services");
        await parts(page, "services").sum.click();
        await clear(page, '[data-sb="services"]', "#cta-services", screen, ".shelf.slim open list");
        const panel = await box(parts(page, "services").panel);
        assert.ok(panel.top >= -0.5 && panel.left >= screen.insets.left && panel.right <= screen.width - screen.insets.right, `panel ${JSON.stringify(panel)}`);
        await page.click("#cta-services");
        await page.click(`[data-day="${await pickableDay(page)}"]`);
        await clear(page, '[data-sb="date"]', "#cta-date", screen, ".shelf.slim date");
        await page.click("#cta-date");
        await page.locator("#slots .slot").nth(2).click();
        await clear(page, '[data-sb="time"]', "#cta-time", screen, ".shelf.slim time");
        await page.click("#cta-time");
        await fillContact(page);
        await page.click("#cta-contact");
        await page.waitForSelector("#otp", { state: "visible" });
        await clear(page, ".authbottom", "#cta-otp", screen, ".authbottom");
        await page.locator("#otp input").fill("123456");
        await page.waitForSelector("#confirm-card", { state: "visible" });
        await clear(page, "[data-screen=confirm] .footer", "#cta-confirm", screen, ".footer");
      });
    });

    test(`salon link, ${name}: the profile and masters cards stay clear`, async () => {
      const env = await salonPage(browser, `wiz-bbc-safe-${name}`, { width: screen.width, height: screen.height });
      const { page } = env;
      try {
        await setInsets(page, screen.insets);
        await clear(page, "[data-screen=profile] .shelf.salon", "[data-screen=profile] .shelf .cta:visible", screen, ".shelf.salon");
        await pickServices(page, S2, S3);
        await page.click("#cta-services");
        await toggleMaster(page, M1);
        await clear(page, '[data-sb="masters"]', "#cta-masters", screen, "masters .shelf");
        assert.deepEqual(env.problems, []);
      } finally {
        await env.context.close();
      }
    });

    test(`review page, ${name}: the send button stays clear`, async () => {
      // A short window: the form must be longer than it, or the bar stands after the content and not at the bottom (as before this change).
      const height = Math.min(screen.height, 600);
      const env = await bookPage(browser, "", { path: `/r/rvopen-test-safe-${name}`, clock: false, width: screen.width, height });
      try {
        await setInsets(env.page, screen.insets);
        await clear(env.page, ".footer", "#rv-submit", { ...screen, height }, "review .footer");
      } finally {
        await env.context.close();
      }
    });
  }

  test("insets 0: the slim card stays at most 62 px", async () => {
    await withPage({ width: PORTRAIT.width, height: PORTRAIT.height }, async (page) => {
      await setInsets(page, NONE);
      await toDate(page);
      await settled(page);
      const { height } = await box(parts(page, "date").card);
      assert.ok(height <= 62, `card is ${height} px`);
    });
  });
});
