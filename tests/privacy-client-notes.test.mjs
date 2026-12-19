// Phase 075 QA (private master notes about a client, text + photos; introduced in privacy 2.3). The version check follows the current policy. No server, no browser, no network:
// reads dist/client, the policy source and docs/claims.md. Runs in `npm run test:static`.
//   1. /privacy shows the front-matter version and PRIVACY_POLICY_VERSION equals its date
//   2. E1 (§2): limits, authors, readers, admin/owner exclusion, client blindness, health data, copy via support
//   3. E2 (§2 «Записи»): the shared booking notes and the private notes are kept apart
//   4. E3 (§5): legal-basis bullet sits directly after the ratings bullet, routes objections to privacy@
//   5. E4 (§6) recipients, E5 (§8) the five deletion triggers, E6 (§11) encryption + private storage
//   6. the ledger has a row for each new statement and the row's anchor is on the page
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { PRIVACY_POLICY_VERSION } from "../src/config/legal.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const DIST = join(ROOT, "dist", "client");
assert.ok(existsSync(DIST), "dist/client is missing: run `npm run build` first");
const html = readFileSync(join(DIST, "privacy.html"), "utf8");
const text = (s) => s.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/&#39;|&apos;|’/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const sectionHtml = (id) => html.split(new RegExp(`<h2[^>]*\\bid="${id}"`))[1]?.split(/<h2[\s>]/)[0] ?? "";
const section = (id) => text(sectionHtml(id));
const bullets = (id) => [...sectionHtml(id).matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
const NOTES = "Нотатки майстра про клієнта.";
/** The E1 paragraph of §2, from its bold lead-in to the end of the paragraph. */
const e1 = () => {
  const p = [...sectionHtml("data").matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]).trim()).find((x) => x.startsWith(NOTES));
  assert.ok(p, `§2 has no paragraph starting «${NOTES}»`);
  return p;
};

describe("/privacy shows the current policy version and the version constant matches", () => {
  const fm = /^version: "([^"]+)"\s*\nupdated: (\S+)/m.exec(read("src/content/legal/uk/privacy.md"));
  test("front matter has a version and date, PRIVACY_POLICY_VERSION equals `updated:`, the page shows both", () => {
    assert.match(fm[1], /^\d+\.\d+$/);
    assert.match(fm[2], /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(PRIVACY_POLICY_VERSION, fm[2]);
    assert.match(text(html), new RegExp(`Версія ${fm[1].replace(".", "\\.")}`));
    assert.match(html, new RegExp(`<time datetime="${fm[2]}"`));
  });
});

describe("§2 E1 «Нотатки майстра про клієнта»", () => {
  test("sits directly after «Відгуки та оцінки»", () => {
    const heads = [...sectionHtml("data").matchAll(/<p[^>]*>\s*<strong>([^<]+)<\/strong>/g)].map((m) => m[1].trim());
    const i = heads.indexOf("Нотатки майстра про клієнта.");
    assert.ok(i > 0, "E1 lead-in missing");
    assert.equal(heads[i - 1], "Відгуки та оцінки.");
  });
  test("per booking: text up to 2000 characters and up to 2 photos; the client may be visible in a photo", () => {
    const p = e1();
    assert.ok(p.includes("текст (до 2000 символів) і до 2 фото"));
    assert.ok(p.includes("На фото може бути видно клієнта."));
  });
  test("authors: independent master, salon master, salon owner who takes clients", () => {
    assert.ok(e1().includes("Нотатки пишуть незалежний майстер, майстер салону і власник салону, який сам приймає клієнтів."));
  });
  test("readers: the author; in a salon also owner and admin, but the admin never sees the owner's own notes", () => {
    const p = e1();
    assert.ok(p.includes("Нотатку бачить її автор."));
    assert.ok(p.includes("У салоні нотатки майстрів бачать також власник і адміністратор салону; нотаток самого власника адміністратор не бачить."));
  });
  test("the client does not see the notes in the app and gets no notifications about them", () => {
    assert.ok(e1().includes("Клієнт ці нотатки в застосунку не бачить і сповіщень про них не отримує."));
  });
  test("health data (D6): recorded only as far as needed to provide the service safely", () => {
    assert.ok(e1().includes("Відомості про здоров'я (наприклад, алергії чи протипоказання) майстер записує лише настільки, наскільки це потрібно, щоб безпечно надати послугу, і не більше."));
  });
  test("a copy of the notes and photos is available on a support request, cross-referencing §9", () => {
    assert.ok(e1().includes("Копію даних про себе, зокрема цих нотаток і фото, клієнт може отримати на запит до служби підтримки (розділ 9)."));
  });
  test("separates the private notes from the shared booking notes", () => {
    assert.ok(e1().includes("Це не ті нотатки запису, що описані вище: закриті нотатки бачить лише майстер чи салон."));
  });
});

describe("§2 E2 «Записи» keeps the shared booking notes apart from the private ones", () => {
  test("the shared-notes sentence is followed by the pointer to the private notes", () => {
    const d = section("data");
    assert.ok(d.includes("Нотатки бачать обидві сторони запису: і клієнт, і майстер або салон. Закриті нотатки майстра про клієнта — окремі дані, див. нижче."));
  });
});

describe("§5 E3 legal basis: the bullet and its privacy@ objection route", () => {
  const li = bullets("purposes");
  const at = li.findIndex((x) => text(x).includes("Нотатки майстрів про клієнтів"));
  const ratings = li.findIndex((x) => text(x).includes("Оцінки й коментарі майстрів і салонів про клієнтів"));
  test("the bullet exists and states the legitimate interest of the master or salon", () => {
    assert.ok(at >= 0, "§5 has no bullet «Нотатки майстрів про клієнтів»");
    const t = text(li[at]);
    assert.ok(t.includes("(текст і фото до запису, яких клієнт не бачить)"));
    assert.ok(t.includes("законний інтерес майстра чи салону пам'ятати, яку послугу і як надано, щоб наступний візит пройшов краще"));
  });
  test("it lets the person object or ask for a copy at privacy@beautica.app with their phone, identity checked as in §3", () => {
    const t = text(li[at]);
    assert.match(li[at], /href="mailto:privacy@beautica\.app"/);
    assert.ok(t.includes("заперечити проти такої обробки або попросити копію цих даних"));
    assert.ok(t.includes("вказавши свій номер телефону; особу підтверджуємо за номером, як описано в розділі 3."));
  });
  test("order: ratings bullet, then notes bullet, then «Скарги, модерація й блокування клієнтів»", () => {
    assert.ok(ratings >= 0, "ratings bullet missing");
    assert.equal(at, ratings + 1, "the notes bullet is not directly after the ratings bullet");
    assert.ok(text(li[at + 1] ?? "").includes("Скарги, модерація й блокування клієнтів"), "the notes bullet is not directly before the complaints bullet");
  });
});

describe("§6 E4 recipients", () => {
  test("only the author, and in a salon the owner and admin, see the private notes; cross-references §2", () => {
    assert.ok(section("recipients").includes("Закриті нотатки майстра про клієнта бачать лише їхній автор, а в салоні — ще власник і адміністратор салону (розділ 2, «Нотатки майстра про клієнта»)."));
  });
});

describe("§8 E5 retention", () => {
  const li = bullets("retention");
  const at = li.findIndex((x) => text(x).trim().startsWith("Нотатки майстра про клієнта"));
  const bookings = li.findIndex((x) => text(x).trim().startsWith("Записи"));
  test("the notes bullet sits directly after «Записи»", () => {
    assert.ok(at >= 0, "§8 has no bullet «Нотатки майстра про клієнта»");
    assert.equal(at, bookings + 1);
  });
  test("kept until the author deletes; stay in the salon when a master leaves", () => {
    const t = text(li[at]);
    assert.ok(t.includes("(текст і фото) — доки автор не видалить нотатку."));
    assert.ok(t.includes("Якщо майстер іде із салону, його нотатки залишаються в салоні."));
  });
  for (const [name, phrase] of [
    ["client deletes the account", "коли клієнт видаляє свій акаунт"],
    ["guest / walk-in data is anonymised", "коли знеособлюються дані клієнта без акаунта — гостя чи клієнта, якого майстер додав сам (розділ 3)"],
    ["the salon is deleted", "коли видаляється салон"],
    ["the independent master deletes the account", "коли незалежний майстер видаляє свій акаунт"],
  ]) {
    test(`deleted with the photos when ${name}`, () => {
      assert.ok(text(li[at]).includes("Нотатки разом із фото видаляються також"), "the «also deleted» lead-in is gone");
      assert.ok(text(li[at]).includes(phrase), `§8 lost «${phrase}»`);
    });
  }
  test("the author's own deletion is the fifth trigger (stated before the list)", () => {
    assert.ok(text(li[at]).includes("доки автор не видалить нотатку"));
  });
  test("«Записи» still says booking notes stay with the master, without claiming that for private notes", () => {
    assert.ok(text(li[bookings]).includes("Нотатки до цих записів (розділ 2) залишаються в журналі майстра."));
  });
});

describe("§11 E6 security", () => {
  test("note text is encrypted; photos are in private storage, opened only in the app via a temporary link", () => {
    assert.ok(section("security").includes("текст нотаток майстрів про клієнтів — у зашифрованому вигляді, а фото до них — у закритому сховищі, звідки їх можна відкрити лише в застосунку за тимчасовим посиланням;"));
  });
  test("it follows the encrypted mail-queue item in the same sentence", () => {
    assert.ok(section("security").includes("службова черга листів — у зашифрованому вигляді; текст нотаток"));
  });
});

describe("docs/claims.md has a row for each new statement", () => {
  const rows = read("docs/claims.md").split("\n").filter((l) => l.startsWith("|") && !/^\|\s*(claim|-)/.test(l)).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  for (const [needle, anchor] of [
    ["up to 2000 characters and up to 2 photos", "privacy#data"],
    ["Independent master writes the notes", "privacy#data"],
    ["Author reads the note", "privacy#data"],
    ["admin never sees the owner's own notes", "privacy#data"],
    ["client never sees the notes", "privacy#data"],
    ["Note text is encrypted", "privacy#security"],
    ["Note photos sit in a private bucket", "privacy#security"],
    ["Notes stay in the salon", "privacy#retention"],
    ["Notes are deleted on author delete", "privacy#retention"],
    ["Notes are deleted when the salon is deleted", "privacy#retention"],
  ]) {
    test(`row «${needle}» exists, points at #${anchor.split("#")[1]}, which is on the page`, () => {
      const r = rows.find((x) => x[0].includes(needle));
      assert.ok(r, `no ledger row «${needle}»`);
      assert.equal(r[1], anchor);
      assert.ok(["live", "not-live"].includes(r[3]), `row status «${r[3]}»`);
      assert.ok(html.includes(`id="${anchor.split("#")[1]}"`));
    });
  }
});
