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

test("malformed team throws", () => {
  for (const bad of ["abcde12345", "ABCDE1234", "ABCDE123456", "ABCDE-2345", " ABCDE12345", 12345])
    assert.throws(() => buildAasa(bad), /teamId/, String(bad));
});
