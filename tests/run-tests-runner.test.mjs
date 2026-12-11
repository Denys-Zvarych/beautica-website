// Guards scripts/run-tests.mjs summary handling: a `node --test` that dies before reporting must be counted as failed (exit >= 1,
// "produced no test summary", never "NaN"); a passing file must print the one-line totals. Server-less: the real script is copied into a
// sandbox with a stub mock API and a fake `npx` (a tiny HTTP 200 server), so no wrangler, dist/ or network is needed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

let sandbox;
const runRunner = (file, extraEnv = {}) => {
  const env = { ...process.env, PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, RUN_TESTS_ALLOW_STALE: "1", ...extraEnv };
  delete env.NODE_TEST_CONTEXT; // else the inner `node --test` would act as a subtest of this one and print no spec summary
  const r = spawnSync(process.execPath, ["scripts/run-tests.mjs", file], { cwd: sandbox, env, encoding: "utf8", timeout: 60_000 });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` };
};

before(() => {
  sandbox = mkdtempSync(join(tmpdir(), "run-tests-runner-"));
  for (const d of ["scripts", "tests/helpers", "dist/server", "bin"]) mkdirSync(join(sandbox, d), { recursive: true });
  copyFileSync(new URL("../scripts/run-tests.mjs", import.meta.url), join(sandbox, "scripts/run-tests.mjs"));
  writeFileSync(join(sandbox, "dist/server/wrangler.json"), "{}");
  writeFileSync(join(sandbox, "tests/helpers/mock-api.mjs"), `export const startMockApi = async () => ({ origin: "http://127.0.0.1:1", close() {} });\n`);
  writeFileSync(
    join(sandbox, "bin/npx"),
    `#!${process.execPath}\nconst port = Number(process.argv[process.argv.indexOf("--port") + 1]);\nrequire("node:http").createServer((q, s) => s.end("ok")).listen(port, "127.0.0.1");\n`,
  );
  chmodSync(join(sandbox, "bin/npx"), 0o755);
});
after(() => rmSync(sandbox, { recursive: true, force: true }));

describe("scripts/run-tests.mjs", () => {
  test("a test file that never reports is counted as failed, with no NaN totals", () => {
    const { status, out } = runRunner(join(sandbox, "does-not-exist.test.mjs"));
    assert.notEqual(status, 0);
    assert.match(out, /produced no test summary/);
    assert.doesNotMatch(out, /NaN/);
  });

  test("a passing file prints the totals line and exits 0", () => {
    const fixture = join(sandbox, "tests", "ok.test.mjs");
    writeFileSync(fixture, `import { test } from "node:test";\ntest("ok", () => {});\n`);
    const { status, out } = runRunner(fixture);
    assert.equal(status, 0, out);
    assert.match(out, /run-tests: 1 tests, 1 pass, 0 fail, 0 skipped, exit 0/);
    assert.doesNotMatch(out, /NaN|produced no test summary/);
  });

  // CI pass 2 selection: TEST_SHARD / TEST_SKIP / --list (no build, no server: they answer before dist/ is looked at).
  const list = (env = {}, ...args) => {
    const e = { ...process.env, PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, ...env };
    delete e.NODE_TEST_CONTEXT;
    delete e.TEST_SHARD; delete e.TEST_SKIP; delete e.TEST_EXCLUDE;
    Object.assign(e, env);
    const r = spawnSync(process.execPath, ["scripts/run-tests.mjs", "--list", ...args], { cwd: sandbox, env: e, encoding: "utf8", timeout: 30_000 });
    return { status: r.status, files: r.stdout.split("\n").filter((l) => l.startsWith("tests/")), out: `${r.stdout}\n${r.stderr}` };
  };
  const NAMES = ["a", "b-x", "book-1", "book-2", "c", "d", "review-z"];
  test("TEST_SHARD i/n partitions the sorted pool: disjoint, union = the pool, round-robin", () => {
    mkdirSync(join(sandbox, "tests"), { recursive: true });
    for (const n of NAMES) writeFileSync(join(sandbox, "tests", `${n}.test.mjs`), "");
    const whole = list().files;
    assert.deepEqual(whole, [...whole].sort());
    assert.ok(whole.length >= NAMES.length);
    const parts = [1, 2, 3].map((i) => list({ TEST_SHARD: `${i}/3` }).files);
    assert.deepEqual([...parts.flat()].sort(), whole);
    assert.equal(new Set(parts.flat()).size, whole.length, "disjoint");
    parts[0].forEach((f) => assert.equal(whole.indexOf(f) % 3, 0));
    assert.deepEqual(list({ TEST_SHARD: "1/1" }).files, whole);
  });
  test("TEST_SHARD is applied after TEST_EXCLUDE and TEST_SKIP", () => {
    const whole = list({ TEST_EXCLUDE: "book-1,review", TEST_SKIP: "^c\\." }).files;
    assert.ok(!whole.some((f) => /book-1|review|\/c\./.test(f)));
    const parts = [1, 2].map((i) => list({ TEST_EXCLUDE: "book-1,review", TEST_SKIP: "^c\\.", TEST_SHARD: `${i}/2` }).files);
    assert.deepEqual([...parts.flat()].sort(), whole);
  });
  test("a malformed TEST_SHARD (0/2, 3/2, x, 1/0) or TEST_SKIP regex exits 2 instead of running everything", () => {
    for (const v of ["0/2", "3/2", "x", "1/0", "1-2"]) assert.equal(list({ TEST_SHARD: v }).status, 2, v);
    assert.equal(list({ TEST_SKIP: "(" }).status, 2);
  });
  test("TEST_SKIP applies to explicit file arguments too: the skipped file is never run (a missing file would fail the run) and the run exits 0", () => {
    const skipped = runRunner("tests/book-gone.test.mjs", { TEST_SKIP: "^book-" });
    assert.equal(skipped.status, 0, skipped.out);
    assert.match(skipped.out, /skipped by selection/);
    assert.match(skipped.out, /book-gone\.test\.mjs/);
    const ran = runRunner("tests/book-gone.test.mjs", { TEST_SKIP: "^review-" });
    assert.notEqual(ran.status, 0, "not skipped: it runs, and a missing file fails");
  });
  test("TEST_SKIP applies to the pool: the skipped names are listed, the rest stay", () => {
    const r = list({ TEST_SKIP: "^(book|review)[-.]" });
    assert.ok(!r.files.some((f) => /book-|review-/.test(f)));
    assert.ok(r.files.includes("tests/a.test.mjs"));
    assert.match(r.out, /skipped by selection/);
  });
});
