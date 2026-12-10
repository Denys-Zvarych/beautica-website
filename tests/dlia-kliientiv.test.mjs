// Phase 070 QA (WEB-88): /dlia-kliientiv, the static client page. HTTP + built-HTML checks, no browser, no network beyond the local wrangler
// (the pixel layout and the 768 px anatomy switch are in scripts/check-responsive.mjs). Copy comes from uk.json, never retyped.
//
// "Eager content image": the shared header logo (LogoTile in <header>) is always eager, so the count excludes <header>:
// exactly ONE other <img> is eager (the hero poster, fetchpriority="high"); the header logo is asserted on its own.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, rawRequest, requireBase, uk } from "./helpers/env.mjs";

requireBase();

const SITE = "https://beautica.app";
const PATH = "/dlia-kliientiv";
const PLAY = "https://play.google.com/store/apps/details?id=com.beautica.app";
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
const strip = (s) => decode(s.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const section = (html, tag) => (new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`).exec(html) ?? [""])[0];
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap((m) => [].concat(JSON.parse(m[1])));
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const imgs = (html) => [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
const links = (block) => [...block.matchAll(/<a\b([^>]*)>/g)].map((m) => ({ href: attr(m[0], "href"), current: /aria-current="page"/.test(m[1]) }));

let cached;
async function page() {
  if (!cached) {
    const r = await rawRequest(PATH);
    assert.equal(r.status, 200, `${PATH} -> ${r.status}`);
    cached = r.body;
  }
  return cached;
}

describe("/dlia-kliientiv head: title, description, H1, canonical, robots", () => {
  test("title and description are the clients.* copy and fit the limits (title <= 60, description <= 155)", async () => {
    const body = await page();
    assert.equal(decode(/<title>([\s\S]*?)<\/title>/.exec(body)[1]), uk.clients.metaTitle);
    assert.equal(decode(/<meta name="description" content="([^"]*)"/.exec(body)[1]), uk.clients.metaDescription);
    assert.ok(uk.clients.metaTitle.length <= 60, `title ${uk.clients.metaTitle.length}`);
    assert.ok(uk.clients.metaDescription.length <= 155, `description ${uk.clients.metaDescription.length}`);
  });

  test("exactly one H1, with the clients.h1 text", async () => {
    const h1 = [...(await page()).matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => strip(m[1]));
    assert.deepEqual(h1, [uk.clients.h1]);
  });

  test("canonical is https://beautica.app/dlia-kliientiv (no slash, no query) and the page is indexable", async () => {
    const body = await page();
    assert.deepEqual([...body.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((m) => m[1]), [`${SITE}${PATH}`]);
    assert.match(body, /<meta name="robots" content="index, follow"/);
    assert.doesNotMatch(body, /noindex/);
  });
});

describe("/dlia-kliientiv JSON-LD", () => {
  test("WebPage names this URL in Ukrainian; BreadcrumbList is Головна (1) then Клієнтам (2), exactly 2 items", async () => {
    const nodes = jsonLd(await page());
    const web = nodes.find((n) => n["@type"] === "WebPage");
    assert.ok(web, "no WebPage");
    assert.equal(web.url, `${SITE}${PATH}`);
    assert.equal(web.name, uk.clients.h1);
    assert.equal(web.inLanguage, "uk");
    const crumbs = nodes.find((n) => n["@type"] === "BreadcrumbList");
    assert.ok(crumbs, "no BreadcrumbList");
    assert.deepEqual(
      crumbs.itemListElement.map((i) => [i.position, i.name, i.item ?? i["@id"]]),
      [
        [1, uk.nav.home, `${SITE}/`],
        [2, uk.clients.crumb, `${SITE}${PATH}`],
      ],
    );
  });

  test("no FAQPage anywhere (type or text)", async () => {
    const body = await page();
    assert.ok(!jsonLd(body).some((n) => n["@type"] === "FAQPage"));
    assert.doesNotMatch(body, /FAQPage/);
  });
});

describe("/dlia-kliientiv sitemap", () => {
  test("sitemap-0.xml lists the page once with lastmod = CLIENTS_LASTMOD (src/lib/seoDates.ts), a real date not in the future", async () => {
    const want = /CLIENTS_LASTMOD\s*=\s*"(\d{4}-\d{2}-\d{2})"/.exec(readFileSync(join(ROOT, "src/lib/seoDates.ts"), "utf8"))?.[1];
    assert.ok(want, "CLIENTS_LASTMOD not found in seoDates.ts");
    const xml = (await rawRequest("/sitemap-0.xml")).body;
    const entries = [...xml.matchAll(/<url><loc>([^<]*)<\/loc><lastmod>([^<]*)<\/lastmod><\/url>/g)].filter((m) => m[1] === `${SITE}${PATH}`);
    assert.equal(entries.length, 1, "sitemap entry count");
    assert.equal(entries[0][2].slice(0, 10), want);
    assert.ok(want <= new Date().toISOString().slice(0, 10), `lastmod ${want} is in the future`);
  });
});

describe("/dlia-kliientiv renders every clients.* string", () => {
  // key -> where it must appear. A key not listed here fails the "all keys mapped" test, so new copy cannot ship unchecked.
  const ALT = ["profileAlt"];
  const ARIA = ["stepsLabel"]; // aria-label of the steps swipe track (W076)
  const META = ["metaTitle", "metaDescription", "crumb"];
  const VISIBLE = ["h1", "lead", "anatTitle", "anat1t", "anat1", "anat2t", "anat2", "anat3t", "anat3", "whyTitle", "w1t", "w1", "w2t", "w2", "w3t", "w3", "linkTitle", "linkLead", "link1", "link2", "link3", "bandText"];

  test("every key under clients.* is mapped by this test", () => {
    assert.deepEqual([...Object.keys(uk.clients)].sort(), [...ALT, ...ARIA, ...META, ...VISIBLE].sort());
  });

  test("visible keys are in the page text (scripts, styles and attributes excluded)", async () => {
    const text = strip(section(await page(), "main"));
    for (const k of VISIBLE) assert.ok(text.includes(uk.clients[k]), `clients.${k} missing from the visible text: ${uk.clients[k]}`);
  });

  test("profileAlt is the alt of the profile poster (step 2) and of the anatomy capture", async () => {
    const alts = imgs(await page()).map((i) => decode(attr(i, "alt") ?? ""));
    assert.equal(alts.filter((a) => a === uk.clients.profileAlt).length, 2);
  });

  test("metaTitle / metaDescription / crumb render in <title>, the description meta and the BreadcrumbList", async () => {
    const body = await page();
    assert.ok(decode(body).includes(`<title>${uk.clients.metaTitle}</title>`));
    assert.ok(decode(body).includes(`name="description" content="${uk.clients.metaDescription}"`));
    assert.ok(jsonLd(body).find((n) => n["@type"] === "BreadcrumbList").itemListElement.some((i) => i.name === uk.clients.crumb));
  });
});

describe("/dlia-kliientiv navigation state", () => {
  test("header: exactly one aria-current tab, «Клієнтам» → /dlia-kliientiv", async () => {
    const nav = section(section(await page(), "header"), "nav");
    const current = links(nav).filter((l) => l.current).map((l) => l.href);
    assert.deepEqual(current, [PATH]);
    assert.ok(strip(nav).includes(uk.nav.clients));
  });

  test("footer: exactly one aria-current row, «Клієнтам» → /dlia-kliientiv", async () => {
    const footer = section(await page(), "footer");
    assert.deepEqual(links(footer).filter((l) => l.current).map((l) => l.href), [PATH]);
    assert.ok(strip(footer).includes(uk.footer.forClients));
  });
});

describe("/dlia-kliientiv closing band", () => {
  test("the deep band's Google Play link carries store_click, google_play, placement clients_band (the only link with that placement)", async () => {
    const body = await page();
    const band = /<section class="cta-band deep"[\s\S]*?<\/section>/.exec(body)?.[0];
    assert.ok(band, "deep band missing");
    const play = [...band.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]).filter((a) => attr(a, "href") === PLAY);
    assert.equal(play.length, 1);
    assert.equal(attr(play[0], "data-event"), "store_click");
    assert.equal(attr(play[0], "data-store"), "google_play");
    assert.equal(attr(play[0], "data-placement"), "clients_band");
    assert.equal((body.match(/data-placement="clients_band"/g) ?? []).length, 1);
  });
});

describe("/dlia-kliientiv images", () => {
  test("exactly one eager image outside the header: the hero poster, fetchpriority high; every other content image is lazy", async () => {
    const body = await page();
    const content = imgs(section(body, "main"));
    const eager = content.filter((i) => attr(i, "loading") === "eager");
    assert.equal(eager.length, 1, "eager content images");
    assert.equal(attr(eager[0], "fetchpriority"), "high");
    assert.ok(/<section class="hero"[\s\S]*?<\/section>/.exec(body)[0].includes(eager[0]), "the eager image is not in the hero");
    assert.equal(decode(attr(eager[0], "alt")), uk.shots.filter);
    for (const i of content) if (i !== eager[0]) assert.equal(attr(i, "loading"), "lazy", `not lazy: ${i.slice(0, 80)}`);
  });

  // Poster = the app-screen PNG behind an <img>; its name is the built `_astro/<name>.<hash>.webp` stem.
  const posters = (html) => {
    const hero = /<section class="hero"[\s\S]*?<\/section>/.exec(html)?.[0];
    const how = /<ol class="how-steps[\s\S]*?<\/ol>/.exec(html)?.[0];
    assert.ok(hero && how, "hero or how-steps block missing");
    const stem = (i) => /\/_astro\/([A-Za-z0-9-]+)\./.exec(attr(i, "src"))?.[1];
    const steps = [...how.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((m) => imgs(m[0])[0]);
    return { hero: imgs(hero)[0], steps, stem };
  };

  test("hero poster and step 1 come from different source assets (client-02-filter vs client-03-results)", async () => {
    const { hero, steps, stem } = posters(await page());
    assert.equal(stem(hero), "client-02-filter");
    assert.equal(stem(steps[0]), "client-03-results");
    assert.notEqual(stem(hero), stem(steps[0]));
  });

  test("step 1 uses the shots.results alt", async () => {
    const { steps } = posters(await page());
    assert.equal(steps.length, 3);
    assert.equal(decode(attr(steps[0], "alt")), uk.shots.results);
  });

  test("no screen appears twice among the hero, the 3 steps and the 2 closing band shots", async () => {
    const body = await page();
    const { hero, steps, stem } = posters(body);
    const band = imgs(/<section class="cta-band deep"[\s\S]*?<\/section>/.exec(body)?.[0] ?? "");
    assert.equal(band.length, 2, "band shots");
    const all = [hero, ...steps, ...band].map(stem);
    assert.equal(all.length, 6);
    assert.equal(new Set(all).size, 6, `duplicate screen in ${all.join(", ")}`);
    const alts = [hero, ...steps].map((i) => attr(i, "alt"));
    assert.equal(new Set(alts).size, 4, "duplicate poster alt");
  });

  test("closing band shots are client-home + salon-page (decorative) and repeat no screen from the hero or the 3 steps", async () => {
    const body = await page();
    const { hero, steps, stem } = posters(body);
    const band = /<section class="cta-band deep"[\s\S]*?<\/section>/.exec(body)?.[0];
    assert.ok(band, "deep band missing");
    const shots = imgs(band);
    assert.deepEqual(shots.map(stem), ["client-home", "salon-page"]);
    for (const s of shots) assert.match(s, /\salt(="")?[\s>]/, "band shot must be decorative (empty alt)");
    const used = new Set([hero, ...steps].map(stem));
    for (const s of shots) assert.ok(!used.has(stem(s)), `band shot ${stem(s)} repeats a hero/step screen`);
  });

  test("the shared header logo is the only other eager image (documented exclusion)", async () => {
    const logo = imgs(section(await page(), "header"));
    assert.equal(logo.length, 1);
    assert.equal(attr(logo[0], "loading"), "eager");
  });

  test("anatomy: 3 items, each with a decorative crop of the SAME capture as the phone frame; no extra crop file is generated", async () => {
    const body = await page();
    const anat = /<div class="anat"[\s\S]*?<\/ul><\/div>/.exec(body)?.[0];
    assert.ok(anat, "anatomy block missing");
    const items = [...anat.matchAll(/<li class="anat-item"[\s\S]*?<\/li>/g)].map((m) => m[0]);
    assert.equal(items.length, 3);
    const urls = (html) => [...html.matchAll(/\/_astro\/master-profile\.[A-Za-z0-9_.-]+\.(?:webp|avif)/g)].map((m) => m[0]);
    const frame = [...new Set(urls(/<div class="anat-ph"[\s\S]*?<\/picture>/.exec(anat)[0]))].sort();
    assert.equal(frame.length, 4, "frame: 2 widths x avif/webp");
    for (const [n, it] of items.entries()) {
      assert.match(it, /<figure class="crop anat-crop" aria-hidden="true"[\s>]/, `item ${n + 1}: crop is decorative`);
      assert.match(imgs(it)[0], /\salt(="")?[\s>]/, `item ${n + 1}: crop alt must be empty`);
      assert.deepEqual([...new Set(urls(it))].sort(), frame, `item ${n + 1}: crop uses other files than the frame`);
    }
    assert.deepEqual([...new Set(urls(body))].sort(), frame, "the page references a master-profile file outside the frame set");
    for (const u of frame) assert.ok(existsSync(join(ROOT, "dist/client", u)), `${u} missing from dist`);
    assert.equal((anat.match(/<span class="ring" aria-hidden="true"/g) ?? []).length, 3);
  });
});

describe("/dlia-kliientiv claims", () => {
  test("every section id that makes product claims has a row in docs/claims.md with an anchor dlia-kliientiv#<id>, and the id exists on the page", async () => {
    const claims = readFileSync(join(ROOT, "docs/claims.md"), "utf8");
    const anchors = [...new Set([...claims.matchAll(/dlia-kliientiv#([A-Za-z0-9_-]+)/g)].map((m) => m[1]))].sort();
    assert.deepEqual(anchors, ["h-anat", "h-how", "h-link", "h-why"]);
    const body = await page();
    for (const a of anchors) assert.ok(body.includes(`id="${a}"`), `#${a} is not on the page`);
  });
});
