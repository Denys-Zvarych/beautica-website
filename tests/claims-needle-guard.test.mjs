// W084: the needle guard of scripts/check-claims.mjs, on fixture trees. Needs no sibling repo, no build, no server.
// The script finds its root from its own path, so each case copies it into <tmp>/site/scripts/ beside a fake ledger and fake siblings.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const BE = "../beautica-backend/src/A.java";
const MO = "../beautica-mobile/lib/a.dart";
const FILES = {
  "beautica-backend/src/A.java": "package x;\n\nint MAX = 50;\n",
  "beautica-mobile/lib/a.dart": "// head\nfinal title = 'Delete';\n",
  "site/src/local.md": "one\ntwo\n",
};

/** Builds a fixture tree with one ledger row per source and runs the guard on it. `env` sees only what a case passes. */
function check(sources, { files = FILES, env = {}, anchor = "src:anchor.astro#anchor-text" } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "claims-guard-"));
  made.push(tmp);
  const put = (rel, text) => {
    mkdirSync(dirname(join(tmp, rel)), { recursive: true });
    writeFileSync(join(tmp, rel), text);
  };
  for (const [rel, text] of Object.entries(files)) put(rel, text);
  put("site/anchor.astro", "anchor-text\n");
  const rows = sources.map((s) => `| c | ${anchor} | \`${s}\` | live |`);
  put("site/docs/claims.md", ["| claim | page anchor | source | status |", "|---|---|---|---|", ...rows, ""].join("\n"));
  mkdirSync(join(tmp, "site/scripts"), { recursive: true });
  copyFileSync(join(ROOT, "scripts/check-claims.mjs"), join(tmp, "site/scripts/check-claims.mjs"));
  const clean = { ...process.env };
  for (const k of ["BACKEND_DIR", "MOBILE_DIR", "REQUIRE_BACKEND", "REQUIRE_MOBILE"]) delete clean[k];
  const r = spawnSync(process.execPath, [join(tmp, "site/scripts/check-claims.mjs")], { encoding: "utf8", timeout: 20_000, env: { ...clean, ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
}
const passes = (r) => assert.equal(r.code, 0, r.out);
const fails = (r, re) => {
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, re);
};

describe("check-claims needle guard", () => {
  test("a needle on the cited line passes, for both siblings", () => {
    const r = check([`${BE}:3#MAX =`, `${MO}:2#final title`]);
    passes(r);
    assert.match(r.out, /2 rows, 0 broken, 0 sibling-source checks skipped/);
  });
  test("a needle on another line fails and names the line to repoint to", () => {
    fails(check([`${BE}:1#MAX =`]), /line 1 lacks «MAX =», it now sits at line 3: repoint \.\.\/beautica-backend\/src\/A\.java:1/);
  });
  test("every line holding a moved needle is named", () => {
    const files = { ...FILES, "beautica-backend/src/A.java": "x\nMAX\ny\nMAX\n" };
    fails(check([`${BE}:1#MAX`], { files }), /now sits at line 2, 4: repoint/);
  });
  test("a cited line past the end of the file fails instead of passing", () => {
    fails(check([`${BE}:999#MAX =`]), /line 999 lacks «MAX =», it now sits at line 3/);
  });
  test("a needle absent from the file is a fact change to escalate, not a repoint", () => {
    const r = check([`${BE}:3#MIN =`]);
    fails(r, /fact changed — escalate: «MIN =» is nowhere in .*\(do not repoint\)/);
    assert.doesNotMatch(r.out, /: repoint /);
  });
  test("a sibling row without a needle fails", () => {
    fails(check([`${BE}:3`]), /sibling source needs a needle/);
    fails(check([`${MO}:2`]), /sibling source needs a needle/);
  });
  test("an empty needle is refused", () => {
    fails(check([`${BE}:3#`]), /source must be `path:line` or `path:line#needle`/);
  });
  test("a row for a repo file needs no needle but keeps the range check", () => {
    passes(check(["src/local.md:2"]));
    fails(check(["src/local.md:40"]), /line 40 out of range/);
  });
  test("a missing sibling source file fails when the repo is present", () => {
    fails(check(["../beautica-backend/src/Gone.java:1#x"]), /source file not found/);
  });
  test("one broken row fails the run while the others pass", () => {
    fails(check([`${BE}:3#MAX =`, `${MO}:1#final title`]), /2 rows, 1 broken/);
  });
});

describe("check-claims sibling checkouts", () => {
  const none = { "site/src/local.md": "one\n" };
  const both = [`${BE}:3#MAX =`, `${MO}:2#final title`];

  test("absent siblings are skipped with a warning", () => {
    const r = check(both, { files: none });
    passes(r);
    assert.match(r.out, /sibling repo absent, source not checked/);
    assert.match(r.out, /2 sibling-source checks skipped/);
  });
  test("a sibling dir without its marker folder counts as absent", () => {
    const r = check(both, { files: { "beautica-backend/README.md": "x", "beautica-mobile/README.md": "x" } });
    passes(r);
    assert.match(r.out, /2 sibling-source checks skipped/);
  });
  test("a missing needle still fails when the sibling is absent", () => {
    fails(check([`${BE}:3`], { files: none }), /sibling source needs a needle/);
  });
  for (const [env, source] of [["REQUIRE_BACKEND", `${BE}:3#MAX =`], ["REQUIRE_MOBILE", `${MO}:2#final title`]])
    test(`${env}=1 turns an absent sibling into a failure`, () => {
      fails(check([source], { files: none, env: { [env]: "1" } }), /sibling repo required but absent/);
    });
  test("REQUIRE_*=0 (failed CI checkout) still skips", () => {
    passes(check(both, { files: none, env: { REQUIRE_BACKEND: "0", REQUIRE_MOBILE: "0" } }));
  });
  test("BACKEND_DIR and MOBILE_DIR move the sibling roots", () => {
    const files = { "ci/be/src/A.java": "a\nb\nMAX = 1\n", "ci/mo/lib/a.dart": "a\nfinal title\n" };
    const r = check(both, { files, env: { BACKEND_DIR: "../ci/be", MOBILE_DIR: "../ci/mo", REQUIRE_BACKEND: "1", REQUIRE_MOBILE: "1" } });
    passes(r);
    assert.match(r.out, /0 sibling-source checks skipped/);
  });
});

describe("check-claims parent docs", () => {
  const row = ["../docs/specs/a.md:1"];

  test("without a parent docs/ the row is skipped with a warning", () => {
    const r = check(row);
    passes(r);
    assert.match(r.out, /parent docs\/ absent, source not checked/);
    assert.match(r.out, /1 rows, 0 broken, 1 sibling-source checks skipped/);
  });
  test("with a parent docs/ a missing file still fails", () => {
    fails(check(row, { files: { ...FILES, "docs/other.md": "x\n" } }), /source file not found/);
  });
  test("with a parent docs/ a present file is checked", () => {
    const files = { ...FILES, "docs/specs/a.md": "x\n" };
    passes(check(row, { files }));
    fails(check(["../docs/specs/a.md:40"], { files }), /line 40 out of range/);
  });
});

describe("check-claims hostile input", () => {
  const files = { ...FILES, "beautica-backend/src/A.java": "call(a.b)[0]*? ^x$ (a+)+\\d\nfooXYZ\n" + "a".repeat(5000) + "!\n" };

  test("regex metacharacters in a needle match literally", () => {
    passes(check([`${BE}:1#call(a.b)[0]*? ^x$ (a+)+\\d`], { files }));
  });
  test("a needle that would match only as a regex does not match", () => {
    fails(check([`${BE}:2#foo.*`], { files }), /fact changed — escalate/);
  });
  test("a backtracking-bomb needle returns promptly", () => {
    fails(check([`${BE}:3#(a+)+$`], { files }), /fact changed — escalate/);
  });

  const secret = { ...FILES, "outside/secret.txt": "root:x:0:0\n" };
  test("a cited path cannot climb out of its sibling root", () => {
    fails(check(["../beautica-backend/../outside/secret.txt:1#root"], { files: secret }), /FAIL row 1/);
  });
  test("absolute and out-of-site paths are refused", () => {
    for (const source of ["/etc/hostname:1", "src/../../outside/secret.txt:1", "../docs/../outside/secret.txt:1"])
      fails(check([source], { files: secret }), /source outside root/);
  });
  test("an `src:` anchor cannot leave the site root", () => {
    fails(check(["src/local.md:1"], { files: secret, anchor: "src:../outside/secret.txt#root" }), /anchor file outside root/);
  });
  test("a sibling path spelled with ./ still needs a needle", () => {
    fails(check([`./${BE}:3`]), /needs a needle/);
  });
});

describe("check-claims CI wiring", () => {
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  const at = (name) => ci.indexOf(`- name: ${name}`);
  const step = ci.slice(at("Claims ledger")).split(/\n\s*- name: /)[0];

  test("the ledger step runs after both sibling checkouts", () => {
    assert.ok(at("Checkout mobile theme") > 0 && at("Checkout backend sources") > 0);
    assert.ok(at("Claims ledger") > Math.max(at("Checkout mobile theme"), at("Checkout backend sources")));
  });
  test("the ledger step requires each sibling whose checkout succeeded", () => {
    assert.match(step, /run: npm run check:claims/);
    for (const [env, id] of [["BACKEND", "backend"], ["MOBILE", "mobile"]]) {
      assert.match(step, new RegExp(`${env}_DIR: beautica-${id}\\n`));
      assert.match(step, new RegExp(`REQUIRE_${env}: \\$\\{\\{ steps\\.${id}\\.outcome == 'success' && '1' \\|\\| '0' \\}\\}`));
    }
  });
});
