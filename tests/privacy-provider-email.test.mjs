// W083 QA (privacy 2.5: the Google / Apple email becomes the account email; Brevo named). The version check follows the current
// policy. No server, no browser, no network: reads dist/client, the policy source and docs/claims.md. Runs in `npm run test:static`.
//   1. /privacy shows the front-matter version; `updated:`, PRIVACY_POLICY_VERSION and the newest pin agree, and the pin matches the body
//   2. the new disclosures are in privacy.md and in the built page, in their sections
//   3. the replaced sentences and the Brevo "add when live" marker are gone
//   4. the ledger holds exactly 18 `Provider email` rows with the right anchor, source and status, and each cited line carries its needle
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { privacyDigest } from "./helpers/legal-pin.mjs";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { siblingPath } from "./helpers/backend.mjs";
import { PRIVACY_POLICY_VERSION } from "../src/config/legal.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const DIST = join(ROOT, "dist", "client");
assert.ok(existsSync(DIST), "dist/client is missing: run `npm run build` first");
const html = readFileSync(join(DIST, "privacy.html"), "utf8");
const md = read("src/content/legal/uk/privacy.md");
const text = (s) => s.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, "").replace(/&#39;|&apos;|’/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");
const sectionHtml = (id) => html.split(new RegExp(`<h2[^>]*\\bid="${id}"`))[1]?.split(/<h2[\s>]/)[0] ?? "";
const mdText = md.replace(/\*\*/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");

describe("privacy 2.5 version and pin", () => {
  const [, version, updated] = /^version: "([^"]+)"\s*\nupdated: (\S+)/m.exec(md);
  const newest = JSON.parse(read("tests/fixtures/privacy-policy-versions.json")).versions.at(-1);
  test("the policy is version 2.5 or later and /privacy shows it with its date", () => {
    const [major, minor] = version.split(".").map(Number);
    assert.ok(major > 2 || (major === 2 && minor >= 5), `version ${version} is older than 2.5`);
    assert.ok(text(html).includes(`Версія ${version}`), `/privacy does not show «Версія ${version}»`);
    assert.ok(html.includes(`<time datetime="${updated}"`), `/privacy does not show ${updated}`);
  });
  test("`updated:`, PRIVACY_POLICY_VERSION and the newest pin are one date, and the pinned sha256 is the body's", () => {
    assert.equal(PRIVACY_POLICY_VERSION, updated);
    assert.equal(newest.version, updated);
    assert.equal(privacyDigest(md), newest.sha256, "the privacy.md body changed without a new pin");
  });
});

describe("the provider-email disclosures are in the source and on /privacy", () => {
  for (const [section, phrase] of [
    ["data", "Пошта від Google або Apple як пошта акаунта"],
    ["data", "@privaterelay.appleid.com"],
    ["data", "який ви підключили останнім"],
    ["data", "пошта, яку ви додали самі"],
    ["data", "надходять SMS на ваш підтверджений номер"],
    ["data", "зареєстрованого в Apple"],
    ["data", "адреса учасника у файлі календаря"],
    ["data", "не використовується в іншому акаунті Beautica"],
    ["data", "змінюється на іншу адресу або видаляється"],
    ["purposes", "щоб надсилати листи на адресу Gmail чи приватну адресу Apple, поки підключено такий вхід"],
    ["recipients", "Brevo (Франція)"],
    ["recipients", "Листи на приватну адресу Apple проходять через службу пересилання Apple"],
    ["retention", "ми зберігаємо в акаунті лише для того, щоб повернути її після відключення входу"],
    ["retention", "поштою знову стає адреса іншого підключеного входу"],
    ["rights", "якщо пошти в акаунті немає або це приватна адреса Apple"],
  ]) {
    test(`§${section}: «${phrase}»`, () => {
      assert.ok(mdText.includes(phrase), `privacy.md lacks «${phrase}»`);
      assert.ok(text(sectionHtml(section)).includes(phrase), `/privacy#${section} lacks «${phrase}»`);
    });
  }
});

describe("the replaced wording is gone", () => {
  for (const phrase of ["не стає вашою поштою для сповіщень", "її ви все одно підтверджуєте кодом", "Про кожну таку зміну"]) {
    test(`neither privacy.md nor /privacy says «${phrase}»`, () => {
      assert.ok(!mdText.includes(phrase), "privacy.md still has it");
      assert.ok(!text(html).includes(phrase), "/privacy still has it");
    });
  }
  test("privacy.md has no `add when live: Brevo` marker", () => assert.ok(!md.includes("add when live: Brevo")));
});

describe("docs/claims.md: the 18 `Provider email` rows", () => {
  // [claim phrase, anchor, needle the cited line must contain, status]
  const ROWS = [
    ["only a verified Gmail address", "data", /APPLE_RELAY_DOMAIN\.equals\(domain\) && !identity\.isEmailRelayDisabled\(\)/, "not-live"],
    ["no code is needed", "data", /confirmEmail\(providerEmail\)/, "not-live"],
    ["replaces the user's own email", "data", /this\.manualEmail = this\.email/, "not-live"],
    ["stops working for sign-in", "data", /userRepository\.findByEmail\(key\)/, "not-live"],
    ["cannot be changed by hand", "data", /EMAIL_MANAGED_BY_PROVIDER/, "not-live"],
    ["the most recently linked one wins", "data", /UserIdentity::getCreatedAt, Comparator\.reverseOrder\(\)/, "not-live"],
    ["after unlink, Apple revoke", "data", /!userRepository\.existsByEmailOnOtherUser\(parked/, "not-live"],
    ["a switch to another address or a removal", "data", /contactChangeNotifier\.emailRemoved\(user\.getId\(\), previous\)/, "not-live"],
    ["held by another Beautica account", "data", /existsByEmailOnOtherUser\(email, user\.getId\(\)\)/, "not-live"],
    ["are never used", "data", /GOOGLE_DOMAIN\.equals\(domain\)/, "not-live"],
    ["go by SMS", "data", /emailSource == SocialProvider\.APPLE/, "not-live"],
    ["domain registered with Apple", "data", /Email Communication/, "not-live"],
    ["the ATTENDEE of the calendar file", "data", /getEmail/, "live"],
    ["our support sees the account email", "data", /senderEmail/, "live"],
    ["sees the reported account's email", "data", /getEmail/, "live"],
    ["relay service forwards relay mail", "recipients", /Apple forwards it/, "not-live"],
    ["deleted with the account", "retention", /ADD COLUMN manual_email/, "not-live"],
    ["Brevo is the email processor", "recipients", /brevo-api/, "live"],
  ];
  const rows = read("docs/claims.md").split("\n").filter((l) => l.startsWith("| Provider email (privacy §")).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
  const rowFor = (phrase) => {
    const hits = rows.filter((r) => r[0].includes(phrase));
    assert.equal(hits.length, 1, `expected one ledger row «${phrase}», found ${hits.length}`);
    return hits[0];
  };

  test("there are exactly 17", () => assert.equal(rows.length, ROWS.length));

  test("each has its anchor (on the page) and its status; not-live rows cite backend src/main with a needle or a phase-689 / phase-083 doc line", () => {
    for (const [phrase, anchor, , status] of ROWS) {
      const [, at, source, is] = rowFor(phrase);
      assert.equal(at, `privacy#${anchor}`, phrase);
      assert.ok(html.includes(`id="${anchor}"`), `no #${anchor} on /privacy`);
      assert.equal(is, status, phrase);
      const code = /^`\.\.\/beautica-backend\/src\/main\/[^`:]+:\d+#[^`]+`$/;
      const doc = /^`\.\.\/docs\/(backend-phases\/phase-689|website-phases\/phase-083)-[\w-]+\.md:\d+(#[^`]+)?`$/;
      assert.ok(code.test(source) || (status === "not-live" && doc.test(source)), `${phrase}: ${source}`);
    }
  });

  // Monorepo docs are absent in the public-repo CI and the backend may be too: doc rows skip there. With the backend on a feature
  // branch, point BACKEND_DIR at an origin/dev worktree (code rows cite origin/dev lines).
  for (const [phrase, , needle] of ROWS) {
    test(`cited line still supports «${phrase}»`, (t) => {
      const [, rel, line] = /`([^`:]+):(\d+)(?:#[^`]+)?`/.exec(rowFor(phrase)[2]);
      const file = siblingPath(rel) ?? join(ROOT, rel); // by path prefix: sibling repo or the monorepo docs
      if (!existsSync(file)) return t.skip("cited repo absent");
      assert.match(readFileSync(file, "utf8").split("\n")[Number(line) - 1] ?? "", needle, `${rel}:${line} no longer supports the claim: repoint the row`);
    });
  }
});
