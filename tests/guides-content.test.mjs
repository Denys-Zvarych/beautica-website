// Content contract for the guide articles (phase 064): src/content/guides/uk/*.md. Source-level, no build or server needed.
// The built-HTML side (H1, TOC, CTA, JSON-LD, hub) is in tests/static-build.test.mjs; sitemap lastmod in tests/headers-seo.test.mjs.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";

const DIR = join(ROOT, "src", "content", "guides", "uk");
const slugs = readdirSync(DIR).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));
const SINGLE_ROUTES = ["/", "/dlia-maistriv"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const parse = (slug) => {
  const src = readFileSync(join(DIR, `${slug}.md`), "utf8");
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(src);
  assert.ok(m, `${slug}: no frontmatter`);
  const fm = {};
  for (const line of m[1].split("\n")) {
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (kv) fm[kv[1]] = kv[2].startsWith("[") ? JSON.parse(kv[2]) : kv[2].replace(/^"(.*)"$/, "$1");
  }
  return { fm, body: m[2], src };
};

// Stems, case-sensitive, so «Київ/Києві/Київська» match but ordinary words do not.
const CITIES = /Київ|Києв|Львів|Львов|Харків|Харков|Одес|Дніпр|Запоріж|Вінниц|Полтав|Чернігів|Чернігов|Житомир|Луцьк|Ужгород|Тернопіл|Франківськ|Черкас|Херсон|Миколаїв|Миколаєв|Кропивницьк|Чернівц|Хмельницьк|Маріупол/;

describe("guide articles: content contract (phase 064)", () => {
  test("there are 9 guides", () => assert.equal(slugs.length, 9));

  for (const slug of slugs) {
    const { fm, body, src } = parse(slug);
    describe(slug, () => {
      test("frontmatter has every required field", () => {
        for (const k of ["title", "metaTitle", "description", "lead", "excerpt", "group", "order", "published", "updated", "related"]) assert.ok(fm[k] !== undefined && fm[k] !== "", `missing ${k}`);
        assert.ok(["clients", "services", "masters"].includes(fm.group), `group ${fm.group}`);
        assert.ok(fm.metaTitle.length <= 60, `metaTitle ${fm.metaTitle.length} > 60`);
        assert.ok(fm.description.length <= 155, `description ${fm.description.length} > 155`);
      });

      test("published and updated are dates, updated >= published", () => {
        assert.match(fm.published, DATE);
        assert.match(fm.updated, DATE);
        assert.ok(fm.updated >= fm.published, `updated ${fm.updated} < published ${fm.published}`);
      });

      test("every related slug is an existing guide, not itself, no duplicates", () => {
        assert.ok(Array.isArray(fm.related) && fm.related.length >= 1 && fm.related.length <= 4);
        for (const r of fm.related) assert.ok(slugs.includes(r), `related «${r}» is not a guide`);
        assert.ok(!fm.related.includes(slug), "relates to itself");
        assert.equal(new Set(fm.related).size, fm.related.length);
      });

      test("2-4 distinct inline body links (related not counted) that resolve to an existing route; body links never point outside the site", () => {
        const hrefs = [...body.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
                for (const h of hrefs) {
          assert.match(h, /^\/[^/]?/, `${h} is not an internal path`);
          const path = h.split("#")[0];
          const ok = SINGLE_ROUTES.includes(path) || (path.startsWith("/porady/") && slugs.includes(path.slice("/porady/".length)));
          assert.ok(ok, `${h} does not resolve to an existing route`);
          assert.notEqual(path, `/porady/${slug}`, "links to itself");
        }
        const distinct = new Set(hrefs.map((h) => h.split("#")[0]));
        assert.ok(distinct.size >= 2 && distinct.size <= 4, `${distinct.size} distinct inline body links (${[...distinct]})`);
      });

      test("no city names, no provider data (phones, e-mails, handles, external links)", () => {
        assert.doesNotMatch(src, CITIES, "city name");
        assert.doesNotMatch(body, /(?:\+?38)?\s?\(?0\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/, "phone number");
        assert.doesNotMatch(body, /[\w.-]+@[\w-]+\.\w+/, "e-mail");
        assert.doesNotMatch(body, /(?:^|\s)@\w/, "social handle");
        assert.doesNotMatch(body, /https?:\/\//, "absolute URL in the text");
      });

      test("no Russian-only letters (ы э ъ ё) anywhere in the file", () => assert.doesNotMatch(src, /[ыэъёЫЭЪЁ]/));

      test("explicit heading ids ({#id}) on every H2, unique (TOC and claim anchors)", () => {
        const h2 = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
        assert.ok(h2.length >= 2, "needs a TOC");
        const ids = h2.map((t) => /\{#([a-z0-9-]+)\}\s*$/.exec(t)?.[1]);
        assert.ok(ids.every(Boolean), `H2 without {#id}: ${h2.filter((t, i) => !ids[i])}`);
        assert.equal(new Set(ids).size, ids.length);
        assert.equal(/^# /m.test(body), false, "H1 comes from the title, not the body");
      });
    });
  }

  test("the files in the content folder are the only guides (no stray non-md file)", () => assert.deepEqual(readdirSync(DIR).filter((f) => !f.endsWith(".md")), []));
  test("the page route exists", () => assert.ok(existsSync(join(ROOT, "src/pages/porady/[slug].astro")) && existsSync(join(ROOT, "src/pages/porady.astro"))));
});
