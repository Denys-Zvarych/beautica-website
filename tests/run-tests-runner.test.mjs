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
const runRunner = (file) => {
  const env = { ...process.env, PATH: `${join(sandbox, "bin")}:${process.env.PATH}`, RUN_TESTS_ALLOW_STALE: "1" };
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
});
