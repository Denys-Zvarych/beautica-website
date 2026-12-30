// Phase 018 QA (legal bump: terms 1.1, privacy 1.3, PRIVACY_POLICY_VERSION 2026-10-29) and the legal-page font change (latin-basic subset).
// Reads dist/client + sources only: no server, no browser, no network (runs in the server-less `site` job via `npm run test:static`, and in `npm test`).
//   1. the version and date a visitor reads on /privacy and /terms are the ones of the Markdown front matter and of src/config/legal.mjs
//   2. docs/claims.md still resolves (script run) and the ledger row that points into our own legal text still lands on that text
//   3. the opt-out button quoted in the policy is the button the review page shows (uk.json)
//   4. the IP-forwarding sentence of the policy is true for every page it names
//   5. the fonts of the legal pages: only basic Latin + Cyrillic are requested, every visible glyph is covered, the files really hold the glyphs, the bytes stay in budget
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";
import { ROOT, uk, IMAGE_LCP_PAGES } from "./helpers/env.mjs";
import { PRIVACY_POLICY_VERSION, TERMS_VERSION } from "../src/config/legal.mjs";
import { BASIC_GLYPHS, BASIC_RANGE } from "../scripts/subset-fonts.mjs";

const DIST = join(ROOT, "dist", "client");
assert.ok(existsSync(DIST), "dist/client is missing: run `npm run build` first");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const page = (p) => readFileSync(join(DIST, `${p}.html`), "utf8");
const front = (md) => ({ version: /^version: "([^"]+)"/m.exec(md)[1], updated: /^updated: (\S+)/m.exec(md)[1] });
const privacyMd = read("src/content/legal/uk/privacy.md");
const termsMd = read("src/content/legal/uk/terms.md");
const KB = 1024;

/** What LegalPage.astro prints: «Версія X» and «<label>: <time datetime>d month yyyy</time>». */
const shownDate = (iso) => new Date(iso.slice(0, 10)).toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The meta line of LegalPage as built (Astro adds data-astro-cid-* attributes to every element). */
const shown = (version, iso) => new RegExp(`<span[^>]*>${uk.legal.version.replace("{version}", version).replace(/\./g, "\\.")}</span><span[^>]*>[^<]*<time datetime="${iso.slice(0, 10)}"[^>]*>${shownDate(iso).replace(/\./g, "\\.")}</time>`);
const visibleText = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<head>[\s\S]*?<\/head>/, "").replace(/<[^>]+>/g, " ");

describe("the version and the date shown on the legal pages come from the sources of truth", () => {
  test("/privacy shows the privacy.md version and date, and that date is PRIVACY_POLICY_VERSION (what every guest consent records)", () => {
    const { version, updated } = front(privacyMd);
    const html = page("privacy");
    assert.equal(updated, PRIVACY_POLICY_VERSION, "privacy.md `updated:` and legal.mjs PRIVACY_POLICY_VERSION must be bumped together");
    assert.match(html, shown(version, updated), `/privacy does not show «Версія ${version}» / ${updated} (${shownDate(updated)})`);
  });
  test("/terms shows the terms.md version and date", () => {
    const { version, updated } = front(termsMd);
    const html = page("terms");
    assert.match(html, shown(version, updated), `/terms does not show «Версія ${version}» / ${updated} (${shownDate(updated)})`);
  });
  test("the shipped versions are the current ones: both `updated:` dates equal the legal.mjs constants, are in the pin fixtures as the newest entry, and the version label is X.Y (the backend gate compares the date string)", () => {
    const pins = (f) => JSON.parse(read(`tests/fixtures/${f}`)).versions.at(-1).version;
    assert.equal(front(privacyMd).updated, PRIVACY_POLICY_VERSION);
    assert.equal(front(termsMd).updated, TERMS_VERSION);
    assert.equal(pins("privacy-policy-versions.json"), PRIVACY_POLICY_VERSION, "newest privacy pin is the current version");
    assert.equal(pins("terms-versions.json"), TERMS_VERSION, "newest terms pin is the current version");
    assert.match(front(privacyMd).version, /^\d+\.\d+$/);
    assert.match(front(termsMd).version, /^\d+\.\d+$/);
  });
});

describe("docs/claims.md after the bump", () => {
  test("every row resolves (source line in range, page anchor in the build): npm run check:claims exits 0", () => {
    const r = spawnSync(process.execPath, ["scripts/check-claims.mjs"], { cwd: ROOT, encoding: "utf8" });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /, 0 broken,/);
  });
  test("a row that points into our own legal text lands on the sentence it claims (the line numbers moved with the bump)", () => {
    const ledger = read("docs/claims.md");
    const own = [...ledger.matchAll(/^\|([^|]+)\|[^|]+\|\s*`(src\/content\/legal\/uk\/([\w-]+\.md)):(\d+)`/gm)];
    assert.ok(own.length >= 1, "no ledger row points into src/content/legal: the parser is broken or the row was removed");
    const needle = { "Reply to a deletion request within 30 calendar days": "протягом 30 календарних днів" };
    for (const [, claim, file, , line] of own) {
      const key = Object.keys(needle).find((k) => claim.includes(k));
      assert.ok(key, `unpinned ledger row into ${file}:${line}: add its phrase to this test (${claim.trim().slice(0, 60)})`);
      assert.ok(read(file).split("\n")[Number(line) - 1].includes(needle[key]), `${file}:${line} no longer contains «${needle[key]}»: repoint the ledger row`);
    }
  });
  test("the claims of the bump (reports, moderation, blocks, guest review, opt-out) keep their ledger rows (a row gone = a claim nobody checks)", () => {
    const rows = read("docs/claims.md").split("\n").filter((l) => l.startsWith("|"));
    const want = {
      "Reports (terms §7, privacy §2): the report comment holds at most 500": 1,
      "Reports (terms §7): the report is anonymous": 1,
      "Moderation (terms §4): 3 different clients": 1,
      "Moderation (privacy §8): resolved reports": 1,
      "Blocks (terms §6, privacy §2): registered client": 1,
      "Guest review (terms §4, privacy §2): published name": 1,
      "Guest review invite (privacy §3): one SMS per visit": 1,
      "Guest review (privacy §3): comment up to 2000": 1,
      "Guest review opt-out (privacy §3): the button text": 1,
      "Guest review (privacy §4): the review page /r/{token} loads no analytics": 1,
    };
    for (const [prefix, n] of Object.entries(want)) assert.equal(rows.filter((r) => r.startsWith(`| ${prefix}`)).length, n, `ledger row «${prefix}…» missing`);
    for (const r of rows.filter((r) => /^\| (Reports|Moderation|Blocks|Guest review)/.test(r))) assert.match(r, /\| (live|not-live) \|$/, `row without a live/not-live status: ${r.slice(0, 70)}`);
  });
});

describe("W082 social sign-in disclosures keep their claims-ledger rows (privacy 2.4)", () => {
  // claim prefix -> phrase the cited backend/phase-doc line must still contain (a moved or rewritten source line fails here).
  const NEEDLES = {
    "from Google we get the account identifier": /given_name/,
    "the phone is never taken from the provider": /never taken from Google/,
    "the provider name pre-fills": /suggestedName/,
    "no Google token is kept": /No Google token is held server-side/,
    "the security notice on link and unlink": /security notice/,
    "shows which provider account is linked": /each linked provider with its masked email/,
    "provider data is not used for advertising": /none of it for advertising/,
    "Google and Apple act as independent controllers": /independent providers/,
    "nothing is sent to Google": /JWKS/,
    "to Apple the server sends the one-time authorization code": /authorizationCode/,
    "Apple server notifications (access revoked": /consent-revoked/,
    "Apple relay on/off notifications": /email-disabled/,
    "the Apple token is stored encrypted": /encrypted/,
    "the Apple token is revoked on unlink": /expired Apple ticket/,
    "unfinished sign-up / link data lives 15 minutes": /15 min/,
    "expired tickets are deleted by an hourly job": /Hourly/,
    "account deletion removes every linked sign-in identity": /removes every linked sign-in identity/,
    "the last sign-in method cannot be unlinked": /LAST_SIGN_IN_METHOD/,
  };
  const rows = read("docs/claims.md").split("\n").filter((l) => l.startsWith("| Social sign-in (privacy"));
  test("one not-live row per disclosure, citing B671-B674 phase docs (or the W082 phase for policy-only statements)", () => {
    assert.equal(rows.length, Object.keys(NEEDLES).length, "row count differs from the pinned disclosure list: add/remove the needle together with the row");
    for (const r of rows) {
      assert.match(r, /\| privacy#(data|purposes|recipients|transfers|retention) \|/, `bad anchor: ${r.slice(0, 60)}`);
      assert.match(r, /`\.\.\/docs\/(backend-phases\/phase-67[1-4]-[\w-]+|website-phases\/phase-082-[\w-]+)\.md:\d+` \| not-live \|$/, `not-live row must cite B671-B674 / W082: ${r.slice(0, 60)}`);
    }
  });
  test("each cited source line still says what the disclosure claims (skipped when the monorepo docs are absent, as in the public-repo CI)", () => {
    for (const [prefix, needle] of Object.entries(NEEDLES)) {
      const row = rows.find((r) => r.includes(`| Social sign-in (privacy §`) && r.split("|")[1].includes(prefix));
      assert.ok(row, `ledger row «${prefix}…» missing`);
      const [, rel, line] = /`(\.\.\/docs\/[^`:]+):(\d+)`/.exec(row);
      const file = join(ROOT, rel);
      if (!existsSync(file)) continue;
      assert.match(readFileSync(file, "utf8").split("\n")[Number(line) - 1], needle, `${rel}:${line} no longer supports «${prefix}»: repoint the row`);
    }
  });
  test("the policy discloses what the rows claim (the sign-in block exists in privacy.md and is in the built /privacy)", () => {
    for (const phrase of ["**Вхід через Google або Apple.**", "Токенів Google ми не зберігаємо", "лише одноразовий код входу"]) {
      assert.ok(privacyMd.includes(phrase), `privacy.md lost «${phrase}»`);
      assert.ok(page("privacy").includes(phrase.replace(/\*\*/g, "")), `/privacy lacks «${phrase}»`);
    }
  });
});

describe("the opt-out button quoted in the policy is the page's button", () => {
  test("privacy.md quotes «uk.review.optOut» verbatim, and /privacy renders it", () => {
    assert.equal(uk.review.optOut, "Не надсилати мені такі СМС", "the button text changed: update the policy sentence and bump the version");
    assert.ok(privacyMd.includes(`«${uk.review.optOut}»`), "privacy.md quotes a button text that is not the page's");
    assert.ok(page("privacy").includes(`«${uk.review.optOut}»`), "the built /privacy does not show the quote");
  });
});

describe("the IP-forwarding sentence of the policy is true for every page it names (master, salon, review form)", () => {
  test("privacy §3 names master, salon and review pages, and each of the three SSR pages forwards the visitor IP", () => {
    const line = privacyMd.split("\n").find((l) => l.startsWith("- **Технічні дані перегляду:**"));
    assert.ok(line, "the «Технічні дані перегляду» bullet is gone");
    assert.match(line, /сторінку майстра, салону чи відгуку за посиланням/);
    assert.match(line, /вона не потрапляє в запис/);
    // Master and salon share one loader: the page calls it, it reads the header and hands `ip` to the kind's fetch, which puts it on the info request.
    const loader = read("src/lib/booking/linkPage.ts");
    const info = read("src/lib/booking/info.ts");
    assert.match(loader, /const ip = astro\.request\.headers\.get\("cf-connecting-ip"\) \?\? undefined;/, "the shared loader does not read the visitor IP");
    assert.match(loader, /kind\.fetch\(cfg, slug, ip\)/, "the shared loader reads the IP but does not hand it to the kind's fetch");
    assert.match(info, /if \(ip\) headers\["X-Beautica-Client-IP"\] = ip;[\s\S]*await fetch\([^\n]*\{ headers,/, "the backend request does not carry the visitor IP");
    for (const [what, file, kind, fetcher] of [["master", "src/pages/book/[slug].astro", "MASTER_LINK", "fetchMasterInfo"], ["salon", "src/pages/book/s/[slug].astro", "SALON_LINK", "fetchSalonInfo"]]) {
      const src = read(file);
      assert.match(src, /import \{[^}]*\bloadLinkPage\b[^}]*\} from "(\.\.\/)+lib\/booking\/linkPage";/, `${what} page does not import the shared loader`);
      assert.match(src, new RegExp(`await loadLinkPage\\(Astro, ${kind}\\)`), `${what} page does not load through the shared loader`);
      assert.match(loader, new RegExp(`export const ${kind}: [^\\n]*\\{\\s*fetch: ${fetcher},`), `${what}: the shared loader uses another fetch`);
      assert.match(info, new RegExp(`export const ${fetcher} = \\([^)]*\\bip\\?: string\\)[^\\n]*=>\\s*get\\(cfg, \`[^\`]*/info\`, ip,`), `${what}: ${fetcher} drops the visitor IP`);
    }
    const review = read("src/pages/r/[token].astro");
    assert.match(review, /headers\.get\("cf-connecting-ip"\)/, "review form page does not read the visitor IP");
    assert.match(review, /\bip\b[^\n]*\)|\{[^}]*\bip\b[^}]*\}|, ip\b/, "review form page reads the IP but does not hand it on");
  });
  test("report privacy: the author is not told who reported; the team message carries the comment and the content, never the reporter", () => {
    const line = privacyMd.split("\n").find((l) => l.startsWith("**Скарги на контент.**"));
    assert.ok(line, "the «Скарги на контент» paragraph is gone");
    assert.match(line, /Автору контенту ми не повідомляємо, хто поскаржився/);
    for (const phrase of ["ваш коментар, якщо ви його написали", "оцінку й текст відгуку", "електронну пошту власника", "Хто поскаржився, ми в ньому не вказуємо"]) assert.ok(line.includes(phrase), `the paragraph lost «${phrase}»`);
    assert.doesNotMatch(line, /без вашого коментаря|ідентифікатор вашого акаунта, без/);
  });
});

describe("W085 report-mail correction (privacy 2.6)", () => {
  const html = page("privacy").replace(/&#39;|’/g, "'"); // Astro typographs the apostrophe
  const t1 = "Повідомлення нашій команді містить номер скарги, тип і ідентифікатор об'єкта, причину, кількість відкритих скарг на цей об'єкт, ваш коментар, якщо ви його написали, і сам контент: оцінку й текст відгуку, фото з портфоліо або, якщо скарга на профіль, його ім'я чи назву, фото й електронну пошту власника. Хто поскаржився, ми в ньому не вказуємо.";
  const t3 = "Лист нашій команді про скаргу (з коментарем і контентом) зберігається окремо, у поштовій скриньці підтримки, доки це потрібно для розгляду скарги.";
  test("the built /privacy carries the new sentences and none of the old ones", () => {
    for (const phrase of [t1, t3, "скарг на контент нам"]) assert.ok(html.includes(phrase), `/privacy lacks «${phrase.slice(0, 60)}»`);
    for (const phrase of ["без вашого коментаря", "скарг на профілі"]) assert.ok(!html.includes(phrase), `/privacy still has «${phrase}»`);
  });
  test("the report ledger rows are exactly the W085 ones", () => {
    const rows = read("docs/claims.md").split("\n").filter((l) => l.startsWith("| Reports (privacy §"));
    const want = [
      "the team mail carries the report number, target type and id, reason",
      "the team mail carries the number of open reports on the target",
      "the team mail carries the reporter's comment, if written",
      "the team mail carries the review text and stars",
      "the team mail carries the portfolio photo",
      "the team mail carries the profile name and photo",
      "the team mail does not say who reported",
      "the mail copy stays in the support mailbox while the report needs it",
    ];
    assert.deepEqual(rows.map((r) => r.split("|")[1].trim().replace(/^Reports \(privacy §\d\): /, "")), want);
    assert.doesNotMatch(read("docs/claims.md"), /never the comment/);
  });
});

describe("legal-page fonts: basic Latin + Cyrillic only", () => {
  const LEGAL = ["privacy", "terms", "support", "delete-account"];
  const expand = (r) => new Set(r.split(",").flatMap((p) => { const [a, b = a] = p.slice(2).split("-").map((h) => parseInt(h, 16)); return Array.from({ length: b - a + 1 }, (_, i) => a + i); }));
  const cyrillic = expand(/nunito-cyrillic[\s\S]*?unicode-range: ([^;]+);/.exec(read("src/styles/fonts.css"))[1]);
  const covered = new Set([...expand(BASIC_RANGE), ...cyrillic, 0x20b4]); // + the hryvnia face of fonts.css (always loaded, 1.3 KB)

  /** The code points of a (variable) woff2: brotli stream -> cmap table -> format 4 / 12 subtables. */
  function woff2Cmap(buf) {
    assert.equal(buf.toString("latin1", 0, 4), "wOF2");
    const n = buf.readUInt16BE(12);
    let o = 48;
    const base128 = () => { let v = 0; for (let i = 0; i < 5; i++) { const b = buf[o++]; v = v * 128 + (b & 0x7f); if (!(b & 0x80)) return v; } throw new Error("bad UIntBase128"); };
    const dir = [];
    for (let i = 0; i < n; i++) {
      const flags = buf[o++];
      const tag = (flags & 0x3f) === 0x3f ? (o += 4, buf.toString("latin1", o - 4, o)) : flags & 0x3f; // 0 = cmap, 3 = hmtx, 10 = glyf, 11 = loca in the known-tag table
      const orig = base128();
      const ver = flags >> 6;
      const transformed = tag === 10 || tag === 11 ? ver === 0 : tag === 3 ? ver === 1 : false;
      dir.push({ tag, len: transformed ? base128() : orig });
    }
    const compressed = buf.subarray(o, o + buf.readUInt32BE(20));
    const data = brotliDecompressSync(compressed);
    const at = dir.findIndex((d) => d.tag === 0 || d.tag === "cmap");
    assert.ok(at >= 0, "no cmap table");
    const cmap = data.subarray(dir.slice(0, at).reduce((s, d) => s + d.len, 0));
    const cps = new Set();
    for (let i = 0; i < cmap.readUInt16BE(2); i++) {
      const sub = cmap.subarray(cmap.readUInt32BE(4 + i * 8 + 4));
      const fmt = sub.readUInt16BE(0);
      if (fmt === 4) {
        const seg = sub.readUInt16BE(6) / 2;
        for (let s = 0; s < seg; s++) {
          const end = sub.readUInt16BE(14 + s * 2), start = sub.readUInt16BE(16 + seg * 2 + s * 2);
          for (let c = start; c <= Math.min(end, 0xfffe); c++) cps.add(c);
        }
      } else if (fmt === 12) {
        for (let g = 0; g < sub.readUInt32BE(12); g++) { const e = 16 + g * 12; for (let c = sub.readUInt32BE(e); c <= sub.readUInt32BE(e + 4); c++) cps.add(c); }
      }
    }
    return cps;
  }

  test("the built CSS of a legal page declares the basic face AFTER the full Latin face (the later rule wins); other pages never declare it", () => {
    for (const p of LEGAL) {
      const html = page(p);
      for (const fam of ["nunito", "comfortaa"]) {
        const full = html.search(new RegExp(`url\\(/_astro/${fam}-latin-wght-normal`));
        const basic = html.search(new RegExp(`url\\(/_astro/${fam}-latin-basic-wght-normal`));
        assert.ok(basic > 0, `/${p}: no ${fam} latin-basic @font-face in the inlined CSS`);
        assert.ok(full > 0 && basic > full, `/${p}: ${fam} basic face (${basic}) must come after the full face (${full})`);
      }
    }
    for (const p of IMAGE_LCP_PAGES) assert.match(page(p), /latin-basic/, `/${p}: an image-LCP page must carry the basic subset (phase 073)`);
    // every other top-level page keeps the full Latin face only (the legal pages and the /porady hub use the basic one too)
    for (const p of ["404", ...readdirSync(DIST).filter((n) => n.endsWith(".html")).map((n) => n.slice(0, -5))].filter((p, i, a) => a.indexOf(p) === i && ![...LEGAL, ...IMAGE_LCP_PAGES, "porady"].includes(p)))
      assert.doesNotMatch(page(p), /latin-basic/, `/${p}: only legal, /porady and the image-LCP pages may carry the basic subset`);
  });

  const fullLatin = expand(/nunito-latin-wght[\s\S]*?unicode-range: ([^;]+);/.exec(read("src/styles/fonts-latin.css"))[1]); // phase 076: the full Nunito Latin face moved out of fonts.css

  test("every character a legal page shows that the FULL Latin face covers is also in the basic subset or Cyrillic (otherwise the browser fetches the 70 KB Latin face on top)", () => {
    for (const p of LEGAL) {
      const text = visibleText(page(p)).replace(/&nbsp;/g, "\u00a0");
      const lost = [...new Set([...text].filter((ch) => { const c = ch.codePointAt(0); return fullLatin.has(c) && !covered.has(c) && !/\s/.test(ch); }))].map((ch) => `${ch} U+${ch.codePointAt(0).toString(16).toUpperCase()}`);
      assert.deepEqual(lost, [], `/${p} shows glyphs only the full Latin face has: ${lost.join(", ")}`);
    }
  });

  test("the two basic woff2 files really contain every glyph of BASIC_GLYPHS that the source Latin face has (the unicode-range promises it)", () => {
    for (const fam of ["nunito", "comfortaa"]) {
      const cps = woff2Cmap(readFileSync(join(ROOT, "src", "fonts", `${fam}-latin-basic-wght-normal.woff2`)));
      const source = woff2Cmap(readFileSync(join(ROOT, "node_modules/@fontsource-variable", fam, "files", `${fam}-latin-wght-normal.woff2`)));
      const missing = BASIC_GLYPHS.filter((c) => source.has(c) && !cps.has(c)).map((c) => "U+" + c.toString(16).toUpperCase());
      assert.deepEqual(missing, [], `${fam}-latin-basic lacks glyphs the CSS range claims: ${missing.join(",")}`);
      for (const c of [..."AZaz09@:/-"].map((x) => x.codePointAt(0))) assert.ok(cps.has(c), `${fam}-latin-basic lacks ${String.fromCodePoint(c)}`);
    }
  });

  test("bytes: each legal page preloads exactly 2 Cyrillic + 2 basic files, no more, and the four files stay <= 90 KB (budget 110, headroom >= 20)", () => {
    for (const p of LEGAL) {
      const hrefs = [...page(p).matchAll(/<link rel="preload" as="font"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(hrefs.length, 4, `/${p} preloads ${hrefs.length} fonts: ${hrefs}`);
      const bytes = hrefs.reduce((s, h) => s + statSync(join(DIST, h)).size, 0);
      assert.ok(bytes <= 90 * KB, `/${p} preloads ${bytes} B of fonts (> 90 KB): the basic subset is no longer small`);
    }
  });
});
