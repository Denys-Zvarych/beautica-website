// Phase 659b (website slice) guards: the portable tooling must keep working on macOS and keep being run by CI. Server-less, no browser, no network.
//   - Chrome lookup order (scripts/lib/chrome.mjs): CHROME_PATH, then CHROMIUM_PATH, then the first existing candidate; and the four scripts really use it
//   - run-tests.mjs does not touch /proc when it is absent (macOS): a stale server dir is still reaped, the run still passes
//   - ci.yml runs both guard self-tests (a guard whose self-test is not run can rot into a no-op)
//   - the vendored portability files keep their canonical header (full cross-repo parity lives in the monorepo root portable_parity.test.sh)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { findChrome } from "../scripts/lib/chrome.mjs";
import { ROOT } from "./helpers/env.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

describe("findChrome: lookup order", () => {
  const present = (...paths) => ({ exists: (p) => paths.includes(p) });
  const LIST = ["/usr/bin/chromium", "/usr/bin/google-chrome", MAC_CHROME];
  test("CHROME_PATH beats CHROMIUM_PATH and every candidate", () => {
    assert.equal(findChrome(LIST, { env: { CHROME_PATH: "/c", CHROMIUM_PATH: "/m" }, ...present(...LIST) }), "/c");
  });
  test("CHROMIUM_PATH beats the candidates when CHROME_PATH is unset", () => {
    assert.equal(findChrome(LIST, { env: { CHROMIUM_PATH: "/m" }, ...present(...LIST) }), "/m");
  });
  test("no env: the first candidate that exists wins, the macOS app path is found when it is the only one", () => {
    assert.equal(findChrome(LIST, { env: {}, ...present("/usr/bin/google-chrome", MAC_CHROME) }), "/usr/bin/google-chrome");
    assert.equal(findChrome(LIST, { env: {}, ...present(MAC_CHROME) }), MAC_CHROME);
  });
  test("nothing found: undefined (Playwright then reports its own error)", () => {
    assert.equal(findChrome(LIST, { env: {}, ...present() }), undefined);
  });
  test("envKeys narrows the env lookup (lighthouse-ssr honours CHROME_PATH only)", () => {
    assert.equal(findChrome(LIST, { env: { CHROMIUM_PATH: "/m" }, envKeys: ["CHROME_PATH"], ...present("/usr/bin/chromium") }), "/usr/bin/chromium");
  });
});

describe("the four browser scripts use the shared lookup and know the macOS Chrome path", () => {
  for (const f of ["check-axe", "check-responsive", "measure-cls", "lighthouse-ssr"]) {
    test(`scripts/${f}.mjs`, () => {
      const src = read(`scripts/${f}.mjs`);
      assert.match(src, /import \{ findChrome \} from "\.\/lib\/chrome\.mjs"/);
      assert.match(src, /= findChrome\(\[/);
      assert.ok(src.includes(MAC_CHROME), "macOS Chrome path in the candidates");
      assert.doesNotMatch(src, /process\.env\.CHROME_PATH \?\?/, "no private copy of the env lookup");
    });
  }
});

describe("scripts/run-tests.mjs without /proc (macOS)", () => {
  let sandbox;
  before(() => {
    sandbox = mkdtempSync(join(tmpdir(), "portable-tooling-"));
    for (const d of ["scripts", "tests/helpers", "dist/server", "bin", "tmp"]) mkdirSync(join(sandbox, d), { recursive: true });
    copyFileSync(join(ROOT, "scripts/run-tests.mjs"), join(sandbox, "scripts/run-tests.mjs"));
    writeFileSync(join(sandbox, "dist/server/wrangler.json"), "{}");
    writeFileSync(join(sandbox, "tests/helpers/mock-api.mjs"), `export const startMockApi = async () => ({ origin: "http://127.0.0.1:1", close() {} });\n`);
    writeFileSync(join(sandbox, "tests/ok.test.mjs"), `import { test } from "node:test";\ntest("ok", () => {});\n`);
    writeFileSync(join(sandbox, "bin/npx"), `#!${process.execPath}\nconst port = Number(process.argv[process.argv.indexOf("--port") + 1]);\nrequire("node:http").createServer((q, s) => s.end("ok")).listen(port, "127.0.0.1");\n`);
    chmodSync(join(sandbox, "bin/npx"), 0o755);
    // Preload: /proc looks absent, and listing it would throw like on macOS.
    writeFileSync(
      join(sandbox, "no-proc.mjs"),
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const exists = fs.existsSync, readdir = fs.readdirSync;
fs.existsSync = (p) => (String(p) === "/proc" ? false : exists(p));
fs.readdirSync = (p, ...r) => { if (String(p) === "/proc") throw Object.assign(new Error("ENOENT /proc"), { code: "ENOENT" }); return readdir(p, ...r); };
syncBuiltinESMExports();\n`,
    );
  });
  after(() => rmSync(sandbox, { recursive: true, force: true }));

  test("a stale wrangler state dir is reaped and the run passes, with /proc absent", () => {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid; // a pid that is gone: its owner is dead
    const stale = join(sandbox, "tmp", "beautica-wrangler-stale");
    mkdirSync(stale);
    writeFileSync(join(stale, "owner.pid"), String(dead));
    const env = { ...process.env, TMPDIR: join(sandbox, "tmp"), PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, RUN_TESTS_ALLOW_STALE: "1", NODE_OPTIONS: `--import=${join(sandbox, "no-proc.mjs")}` };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, ["scripts/run-tests.mjs", "tests/ok.test.mjs"], { cwd: sandbox, env, encoding: "utf8", timeout: 60_000 });
    const out = `${r.stdout}\n${r.stderr}`;
    assert.equal(r.status, 0, out);
    assert.match(out, /run-tests: 1 tests, 1 pass, 0 fail/);
    assert.equal(existsSync(stale), false, "the stale dir is removed even without /proc");
  });
});

describe("CI runs the portability guards' self-tests", () => {
  const ci = read(".github/workflows/ci.yml").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  test("ci.yml: forbid_gnu_only.sh --self-test runs before the scan, and is not made optional", () => {
    const i = ci.indexOf("bash scripts/forbid_gnu_only.sh --self-test");
    assert.ok(i > 0, "self-test line");
    assert.ok(ci.indexOf("bash scripts/forbid_gnu_only.sh\n") > i, "scan after the self-test");
    assert.doesNotMatch(ci, /forbid_[a-z_]+\.sh[^\n]*(\|\||continue-on-error)/);
  });
  test("ci.yml: forbid_pull_request_target_outside_promotion.sh --self-test runs after PyYAML is ensured", () => {
    const yaml = ci.indexOf("import yaml");
    const self = ci.indexOf("forbid_pull_request_target_outside_promotion.sh --self-test");
    assert.ok(yaml > 0 && self > yaml, "self-test after the PyYAML install line");
    assert.ok(ci.indexOf("./scripts/forbid_pull_request_target_outside_promotion.sh\n") > 0, "the real scan still runs");
  });
});

describe("CI runs shellcheck -S error over the tracked shell scripts", () => {
  // The step is located by name and only ITS run: block is asserted (no YAML parser in devDependencies).
  const stepRun = (yml, name) => {
    const lines = yml.split("\n");
    const i = lines.findIndex((l) => l.trim() === `- name: ${name}`);
    if (i < 0) return null;
    const j = lines.findIndex((l, k) => k > i && /^ {6}- /.test(l));
    return lines.slice(i, j < 0 ? undefined : j).filter((l) => !/^\s*#/.test(l)).join("\n");
  };
  const step = (yml = read(".github/workflows/ci.yml")) => stepRun(yml, "shellcheck (errors block)");
  test("ci.yml: the `shellcheck (errors block)` step runs shellcheck -S error over `git ls-files '*.sh'`, not made optional", () => {
    const s = step();
    assert.ok(s, "the step exists");
    assert.match(s, /git ls-files -z '\*\.sh'/);
    assert.match(s, /^\s*\[ "\$\{#files\[@\]\}" -eq 0 \] \|\| shellcheck -S error "\$\{files\[@\]\}"$/m);
    assert.doesNotMatch(s, /continue-on-error|\|\| *(true|:)/);
  });
  test("an unrelated step mentioning shellcheck does not satisfy the pin", () => {
    const fake = read(".github/workflows/ci.yml").replace(/shellcheck -S error "\$\{files\[@\]\}"/, "true") + "\n      - name: other\n        run: shellcheck -S error x\n";
    assert.doesNotMatch(step(fake) ?? "", /shellcheck -S error "\$\{files/);
  });
});

describe("vendored portability files carry the canonical header", () => {
  for (const f of ["_portable.sh", "forbid_gnu_only.sh"]) {
    test(`scripts/${f}`, () => {
      const head = read(`scripts/${f}`).split("\n").slice(0, 2);
      assert.ok(head.includes(`# canonical: Beautifier/scripts/${f}`), `header in the first two lines, got ${JSON.stringify(head)}`);
    });
  }
});
