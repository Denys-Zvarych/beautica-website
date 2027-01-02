// scripts/ci/impact.mjs on an IN-MEMORY src tree: the import walker's edge cases and the selection they drive, independent of the real site (which
// tests/ci-changes.test.mjs covers). Pure Node: no build, no server, no network.
//   edges: dynamic import(), CSS @import / @import url(), `export * from`, directory index, ?raw suffix, import cycles, the Worker route that serves /l/<shell>
//   inputs: content collections (single or double quotes), src/i18n/uk.json namespace diff (added / removed / reordered / unreferenced)
//   robustness: the walker must stay linear on hostile text (ReDoS)
// Falsification hook: CI_IMPACT_MODULE points the whole file at a mutated COPY of impact.mjs (the product file is never touched).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./helpers/env.mjs";

const MODULE = process.env.CI_IMPACT_MODULE ?? join(ROOT, "scripts/ci/impact.mjs");
const { analyze, parseRefs, parseRefsInfo, MAX_SOURCE_BYTES } = await import(pathToFileURL(MODULE).href);

const LHCI = { ci: { collect: { url: ["http://localhost/privacy.html", "http://localhost/terms.html", "http://localhost/l/cancel.html"] } } };
const UK = { clients: { title: "a" }, nav: { home: "b" } };
const TREE = {
  "package.json": JSON.stringify({ scripts: { "test:static": "node --test tests/x.test.mjs", "test:contract": "" } }),
  "lighthouserc.json": JSON.stringify(LHCI),
  "src/i18n/uk.json": JSON.stringify(UK),
  "src/pages/privacy.astro": `---\nimport Foo from "../components/Foo.astro";\nimport "../styles/a.css";\nconst e = await getCollection('legal');\n---\n<Foo />`,
  "src/pages/terms.astro": `---\nimport Bar from "../components/Bar.astro";\nconst t1 = t("clients.title");\n---\n<Bar />`,
  "src/pages/l/cancel.astro": `---\nimport { dur } from "../../lib/booking/dur";\n---\n<p />`,
  "src/pages/c/[token].ts": `export const GET = (c) => c.assets.fetch("/l/cancel");`,
  "src/pages/book/x.astro": `---\nimport B from "../../components/BookOnly.astro";\n---\n<B />`,
  "src/pages/admin/a.astro": `---\nimport A from "../../components/AdminOnly.astro";\n---\n<A />`,
  "src/components/Foo.astro": `---\nconst m = await import("../lib/dyn");\nimport raw from "../lib/raw.txt?raw";\n---\n<p />`,
  "src/components/Bar.astro": `---\nimport { x } from "../lib/index";\nimport "../lib/pkg";\n---\n<p />`,
  "src/components/BookOnly.astro": `---\nimport "../lib/bookonly";\n---\n<p />`,
  "src/components/AdminOnly.astro": `---\nimport "../lib/adminonly";\n---\n<p />`,
  "src/components/Island.astro": `<p>nobody imports me</p>`,
  "src/lib/dyn.ts": `export const d = 1;`,
  "src/lib/raw.txt": `plain`,
  "src/lib/index.ts": `export * from "./cyc-a";`,
  "src/lib/cyc-a.ts": `import { b } from "./cyc-b";\nexport const a = 1;`,
  "src/lib/cyc-b.ts": `import { a } from "./cyc-a";\nexport const b = 1;`,
  "src/lib/pkg/index.ts": `export { deep } from "./deep";`,
  "src/lib/pkg/deep.ts": `export const deep = 1;`,
  "src/lib/bookonly.ts": `export const b = 1;`,
  "src/lib/adminonly.ts": `export const a = 1;`,
  "src/lib/booking/dur.ts": `export const dur = 1;`,
  "src/styles/a.css": `@import "./b.css";\nbody { color: red }`,
  "src/styles/b.css": `@import url("./c.css");`,
  "src/styles/c.css": `.x { color: blue }`,
  "src/content/legal/uk/p.md": `# p`,
};

const mk = (tree = TREE, base = {}) => ({
  read: (p) => (p in tree ? tree[p] : null),
  list: (dir) => Object.keys(tree).filter((p) => p.startsWith(dir + "/")),
  readBase: (p) => (p in base ? base[p] : p in tree ? tree[p] : null),
});
const run = (files, tree = TREE, base) => analyze({ files, ctx: mk(tree, base) }).outputs;
const shape = (o) => [o.run_e2e, o.run_e2e_booking, o.lh_urls, o.lh_admin, o.e2e_scope];
const PRIVACY = [true, false, "/privacy.html", false, "pages"];
const TERMS = [true, false, "/terms.html", false, "pages"];
const isEverything = (o) => o.run_e2e && o.run_e2e_booking && o.run_lighthouse && o.lh_urls === "all" && o.lh_admin && o.e2e_scope === "all";

describe("walker edges: a change deep in the graph selects exactly the pages that reach it", () => {
  test("dynamic import(): lib/dyn.ts <- Foo.astro <- privacy", () => assert.deepEqual(shape(run(["src/lib/dyn.ts"])), PRIVACY));
  test("CSS @import chain (a.css -> b.css -> c.css via @import url()): the leaf reaches the page that imports a.css", () => {
    for (const f of ["src/styles/a.css", "src/styles/b.css", "src/styles/c.css"]) assert.deepEqual(shape(run([f])), PRIVACY, f);
  });
  test("`?raw` suffix is stripped: a raw-imported text file reaches its page", () => assert.deepEqual(shape(run(["src/lib/raw.txt"])), PRIVACY));
  test("`export * from`, a directory index and a named re-export all count; an import cycle terminates", () => {
    for (const f of ["src/lib/cyc-b.ts", "src/lib/cyc-a.ts", "src/lib/index.ts", "src/lib/pkg/deep.ts", "src/lib/pkg/index.ts"]) assert.deepEqual(shape(run([f])), TERMS, f);
  });
  test("the Worker route that serves /l/<shell> depends on that page: dur.ts -> l/cancel.astro (Lighthouse URL) AND c/[token].ts (booking)", () => {
    const o = run(["src/lib/booking/dur.ts"]);
    assert.deepEqual([o.run_e2e_booking, o.e2e_scope, o.lh_urls], [true, "all", "/l/cancel.html"]);
  });
  test("a booking-only chain -> booking + e2e all, no static URL; an admin-only chain -> the admin Lighthouse gate, e2e pages", () => {
    assert.deepEqual(shape(run(["src/lib/bookonly.ts"])), [true, true, "none", false, "all"]);
    assert.deepEqual(shape(run(["src/lib/adminonly.ts"])), [true, false, "none", true, "pages"]);
  });
  test("two files in one diff = the union of both (privacy + terms -> both URLs, sorted)", () => {
    assert.equal(run(["src/lib/dyn.ts", "src/lib/pkg/deep.ts"]).lh_urls, "/privacy.html /terms.html");
  });
  test("every URL reached -> normalised to `all`", () => assert.equal(run(["src/lib/dyn.ts", "src/lib/pkg/deep.ts", "src/lib/booking/dur.ts"]).lh_urls, "all"));
  test("a file no page imports (even though it exists) and a changed path missing from the tree -> everything (deny by default)", () => {
    assert.ok(isEverything(run(["src/components/Island.astro"])));
    assert.ok(isEverything(run(["src/lib/ghost.ts"])));
    assert.ok(isEverything(run([{ path: "src/lib/dyn.ts", status: "D" }])));
  });
});

describe("a file the walker cannot read makes every src change global (fail closed)", () => {
  const withFile = (path, text) => ({ ...TREE, [path]: text });
  test("an oversize file anywhere in src -> a change to a normally selective file runs everything", () => {
    assert.deepEqual(shape(run(["src/lib/dyn.ts"])), PRIVACY); // control
    assert.ok(isEverything(run(["src/lib/dyn.ts"], withFile("src/lib/huge.ts", "export const a = 1;\n" + "// pad\n".repeat(80000)))));
  });
  test("an import-looking token with no string literal (dynamic import(variable), a cut-short statement) -> everything", () => {
    for (const text of ["const m = await import(name);", "import { a } from", "export { a } from;"])
      assert.ok(isEverything(run(["src/lib/dyn.ts"], withFile("src/lib/odd.ts", text))), text);
  });
  test("each unparsed file is reported through onUnparsed with its reason (oversize / dynamic import(variable) / template-literal import)", () => {
    const seen = [];
    const onUnparsed = (path, reason) => seen.push([path, reason]);
    const tree = { ...TREE, "src/lib/huge.ts": "// pad\n".repeat(80000), "src/lib/dynvar.ts": "const m = await import(name);", "src/lib/tpl.ts": "const m = await import(`./x/${y}`);" };
    analyze({ files: ["src/lib/dyn.ts"], ctx: mk(tree), onUnparsed });
    assert.deepEqual(seen.sort(), [["src/lib/dynvar.ts", "dynamic import(variable)"], ["src/lib/huge.ts", "oversize"], ["src/lib/tpl.ts", "template-literal import"]]);
    seen.length = 0;
    analyze({ files: ["src/lib/dyn.ts"], ctx: mk(TREE), onUnparsed });
    assert.deepEqual(seen, [], "a clean tree reports nothing");
  });
  test("prose that merely says `import` in a comment, `import.meta`, a template-literal import and non-literal `export` do not; a template import does", () => {
    for (const text of ["// we import it. */\nexport const a = 1;", "const e = import.meta.env;", "export const b = 2;"])
      assert.deepEqual(shape(run(["src/lib/dyn.ts"], withFile("src/lib/ok.ts", text))), PRIVACY, text);
    assert.ok(isEverything(run(["src/lib/dyn.ts"], withFile("src/lib/tpl.ts", "const m = await import(`./x/${y}`);"))));
  });
});

describe("src/middleware.ts runs on every route", () => {
  const tree = {
    ...TREE,
    "src/middleware.ts": `import { origins } from "./lib/mediaOrigin";\nexport const onRequest = origins;`,
    "src/lib/mediaOrigin.ts": `export const origins = 1;`,
    "src/pages/privacy.astro": TREE["src/pages/privacy.astro"] + `\n<!-- uses -->\n---\nimport { origins } from "../lib/mediaOrigin";\n---`,
  };
  test("a lib file the middleware imports is global even though a page imports it too", () => assert.ok(isEverything(run(["src/lib/mediaOrigin.ts"], tree))));
  test("control: the same page-imported file WITHOUT the middleware edge stays selective", () => {
    const { "src/middleware.ts": _drop, ...noMw } = tree;
    assert.deepEqual(shape(run(["src/lib/mediaOrigin.ts"], noMw)), PRIVACY);
  });
});

describe("the daily check's own files (phase 106)", () => {
  test("smoke.sh or smoke-page.sh alone start the e2e job with the booking-area specs (booking-pages runs it against our Worker)", () => {
    for (const f of ["scripts/ci/smoke.sh", "scripts/ci/smoke-page.sh"]) {
      const o = run([f]);
      assert.deepEqual([o.run_e2e, o.e2e_scope, o.e2e_exclude], [true, "all", ""], f);
    }
  });
});

describe("content collections", () => {
  test("src/content/<coll>/** = a change to every file that calls getCollection/getEntry('<coll>') (single OR double quotes)", () => {
    assert.deepEqual(shape(run(["src/content/legal/uk/p.md"])), PRIVACY);
    const dq = { ...TREE, "src/pages/privacy.astro": TREE["src/pages/privacy.astro"].replace("getCollection('legal')", 'getEntry( "legal", "p")') };
    assert.deepEqual(shape(run(["src/content/legal/uk/p.md"], dq)), PRIVACY);
  });
  test("a collection nothing reads -> everything", () => assert.ok(isEverything(run(["src/content/ghost/a.md"], { ...TREE, "src/content/ghost/a.md": "x" }))));
  test("a collection whose name is only a PREFIX of another (legal vs legalese) is not matched", () => {
    const t = { ...TREE, "src/content/legalese/a.md": "x" };
    assert.ok(isEverything(run(["src/content/legalese/a.md"], t)), "no reader of `legalese`: everything, not privacy");
  });
});

describe("src/i18n/uk.json: only the changed top-level namespaces count", () => {
  const withHead = (head, base = UK) => run(["src/i18n/uk.json"], { ...TREE, "src/i18n/uk.json": JSON.stringify(head) }, { "src/i18n/uk.json": JSON.stringify(base) });
  test("a changed value in `clients` -> the pages that reference \"clients.\" only", () => assert.deepEqual(shape(withHead({ ...UK, clients: { title: "CHANGED" } })), TERMS));
  test("a namespace ADDED in head, or REMOVED from head, still selects its readers", () => {
    assert.deepEqual(shape(withHead({ nav: UK.nav })), TERMS, "clients removed");
    assert.deepEqual(shape(withHead({ ...UK, clients: { title: "a", more: "b" } }, { nav: UK.nav })), TERMS, "clients added");
  });
  test("a key-order or whitespace-only change selects nothing (same JSON)", () => {
    const o = run(["src/i18n/uk.json"], { ...TREE, "src/i18n/uk.json": JSON.stringify({ nav: UK.nav, clients: UK.clients }, null, 4) });
    assert.deepEqual([o.run_e2e, o.run_e2e_booking, o.run_lighthouse, o.lh_admin], [false, false, false, false]);
  });
  test("a changed namespace nobody references -> everything; so is a changed `nav` here (no file reads \"nav.\")", () => {
    assert.ok(isEverything(withHead({ ...UK, zzz: { a: 1 } })));
    assert.ok(isEverything(withHead({ ...UK, nav: { home: "CHANGED" } })));
  });
  test("an unparseable head or base, or a base that does not exist, -> everything", () => {
    assert.ok(isEverything(run(["src/i18n/uk.json"], { ...TREE, "src/i18n/uk.json": "{nope" })));
    assert.ok(isEverything(run(["src/i18n/uk.json"], TREE, { "src/i18n/uk.json": "{nope" })));
    assert.ok(isEverything(run(["src/i18n/uk.json"], TREE, { "src/i18n/uk.json": null })));
  });
});

describe("parseRefs robustness", () => {
  // Load-robust linearity proof. Wall-clock bounds flake on a busy CI box, so each case parses its hostile text at n and at 10n in the SAME child (best of 3
  // each, after a warm-up) and compares: linear = ~10x, quadratic = ~100x, cubic = ~1000x. The ratio must stay < 30, t(10n) must stay under a generous 3 s, and
  // the child is killed at 5 s: a hang is a failure, not a slow test. `gen` is an expression in `n` building the hostile text.
  const scale = (path, gen, n) => {
    const code = `import { pathToFileURL } from "node:url"; const { parseRefs } = await import(pathToFileURL(process.argv[1]).href);
      const best = (size) => { const text = ((n) => ${gen})(size); let m = Infinity; for (let i = 0; i < 3; i++) { const t = performance.now(); parseRefs(${JSON.stringify(path)}, text); m = Math.min(m, performance.now() - t); } return m; };
      best(${n}); const t1 = best(${n}); const t10 = best(${n * 10}); console.log(JSON.stringify({ t1, t10 }));`;
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", code, MODULE], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL" });
    assert.equal(r.error?.code, undefined, `parseRefs did not finish in 5 s (${r.error?.code ?? r.signal})`);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  for (const [name, path, gen, n] of [
    ["`import ` + spaces", "src/x.ts", '"import " + " ".repeat(n * 10)', 5000],
    ["`<script ` repeated", "src/x.astro", '"<script ".repeat(n)', 5000],
    ["`url( ` repeated (CSS)", "src/x.css", '"url( ".repeat(n)', 5000],
    ["`@import ` repeated (CSS)", "src/x.css", '"@import ".repeat(n)', 5000],
    ["`import ` repeated", "src/x.ts", '"import ".repeat(n)', 5000],
    ["`export ` repeated", "src/x.ts", '"export ".repeat(n)', 5000],
    ["`<script '` repeated", "src/x.astro", '"<script \'".repeat(n)', 3000],
    ["`src=\"./` repeated", "src/x.astro", '"src=\\"./".repeat(n)', 3000],
    ["a very long `?` specifier", "src/x.ts", '"import \\"./" + "?".repeat(n * 4) + "\\""', 5000],
  ]) test(`hostile text parses in linear time: ${name} (t(10n)/t(n) < 30, t(10n) < 3 s)`, () => {
    const { t1, t10 } = scale(path, gen, n);
    assert.ok(t10 < 3000, `${name}: t(10n) = ${t10.toFixed(1)} ms`);
    assert.ok(t10 / Math.max(t1, 1) < 30, `${name}: not linear: t(n) = ${t1.toFixed(2)} ms, t(10n) = ${t10.toFixed(2)} ms`);
  });
  test("an oversize source (> 512 KB) is not scanned and marks the walk unparsed", () => {
    const big = "x".repeat(MAX_SOURCE_BYTES + 1);
    assert.equal(parseRefsInfo("src/x.ts", big).unparsed, "oversize");
    assert.equal(parseRefsInfo("src/x.ts", "const a = 1;").unparsed, null);
  });
  test("a 1 500-line named-import list still resolves its specifier (no silent cap)", () => {
    const list = Array.from({ length: 1500 }, (_, i) => `  name${i},`).join("\n");
    assert.deepEqual([...parseRefs("src/x.ts", `import {\n${list}\n} from "./big.ts";`)], ["./big.ts"]);
    assert.deepEqual([...parseRefs("src/x.ts", `export {\n${list}\n} from "./big2.ts";`)], ["./big2.ts"]);
  });
  test("normal inputs still parse after the hostile one (the happy path of the same regexes)", () => {
    const refs = [...parseRefs("src/x.ts", `import a from "./a";\nimport {\n b } from '../b';\nimport "./side";\nconst c = import("./c");`)];
    assert.deepEqual(refs.sort(), ["../b", "./a", "./c", "./side"]);
  });
  test("a multi-line `export { a,\\n b } from './x'` is read like the single-line form", () => {
    assert.ok([...parseRefs("src/x.ts", `export {\n a,\n b\n} from "./x";`)].includes("./x"));
  });
});
