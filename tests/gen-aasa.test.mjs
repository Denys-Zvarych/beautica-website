// Phase 078: gen-aasa (pure builder + file writer, run against a temp dir, never the real public/).
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildAasa, generateAasa } from "../scripts/gen-aasa.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "aasa-"));
const aasaPath = (d) => join(d, ".well-known", "apple-app-site-association");

test("empty team writes no file", () => {
  const d = tmp();
  assert.equal(generateAasa("", d), null);
  assert.equal(existsSync(aasaPath(d)), false);
  rmSync(d, { recursive: true });
});

test("empty team removes a stale file", () => {
  const d = tmp();
  mkdirSync(join(d, ".well-known"));
  writeFileSync(aasaPath(d), "{}");
  generateAasa("", d);
  assert.equal(existsSync(aasaPath(d)), false);
  rmSync(d, { recursive: true });
});

test("valid team writes JSON with both app ids and exactly the two path components", () => {
  const d = tmp();
  generateAasa("ABCDE12345", d);
  const j = JSON.parse(readFileSync(aasaPath(d), "utf8"));
  const ids = ["ABCDE12345.com.beautica.app", "ABCDE12345.com.beautica.app.staging"];
  assert.deepEqual(j.applinks.details[0].appIDs, ids);
  assert.deepEqual(j.applinks.details[0].components, [{ "/": "/invite/accept*" }, { "/": "/bookings/*" }]);
  assert.deepEqual(j.webcredentials.apps, ids);
  rmSync(d, { recursive: true });
});

test("null and undefined team: buildAasa returns null, generateAasa(null) removes a stale file", () => {
  assert.equal(buildAasa(null), null);
  assert.equal(buildAasa(undefined), null);
  const d = tmp();
  mkdirSync(join(d, ".well-known"));
  writeFileSync(aasaPath(d), "{}");
  assert.equal(generateAasa(null, d), null);
  assert.equal(existsSync(aasaPath(d)), false);
  rmSync(d, { recursive: true });
});

test("malformed team throws", () => {
  for (const bad of ["abcde12345", "ABCDE1234", "ABCDE123456", "ABCDE-2345", " ABCDE12345", 12345])
    assert.throws(() => buildAasa(bad), /teamId/, String(bad));
});

// CLI entry (what `prebuild` runs): sandbox copy of the script + config, never the real public/.
import { spawnSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { ROOT } from "./helpers/env.mjs";

function cliSandbox(teamId) {
  const d = tmp();
  mkdirSync(join(d, "scripts"));
  mkdirSync(join(d, "src", "data"), { recursive: true });
  mkdirSync(join(d, "public"));
  copyFileSync(join(ROOT, "scripts/gen-aasa.mjs"), join(d, "scripts/gen-aasa.mjs"));
  writeFileSync(join(d, "src/data/ios-app.json"), JSON.stringify({ teamId, appStoreId: "" }));
  return d;
}
const runCli = (d) => spawnSync(process.execPath, ["scripts/gen-aasa.mjs"], { cwd: d, encoding: "utf8" });

test("CLI: a configured team id writes public/.well-known/apple-app-site-association", () => {
  const d = cliSandbox("ABCDE12345");
  const r = runCli(d);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(d, "public", ".well-known", "apple-app-site-association")));
  rmSync(d, { recursive: true });
});

test("CLI: empty team id exits 0 and removes a stale file", () => {
  const d = cliSandbox("");
  mkdirSync(join(d, "public", ".well-known"));
  writeFileSync(join(d, "public", ".well-known", "apple-app-site-association"), "{}");
  assert.equal(runCli(d).status, 0);
  assert.equal(existsSync(join(d, "public", ".well-known", "apple-app-site-association")), false);
  rmSync(d, { recursive: true });
});

test("CLI: a malformed team id exits non-zero (the build must fail)", () => {
  const d = cliSandbox("bad-team");
  const r = runCli(d);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /teamId/);
  rmSync(d, { recursive: true });
});

test("package.json: prebuild runs gen-aasa (else a configured team id never reaches the build)", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.match(pkg.scripts.prebuild ?? "", /scripts\/gen-aasa\.mjs/);
});
