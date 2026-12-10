// Node parity: CI runs `.nvmrc`; Workers Builds (production) runs the `NODE_VERSION` build variable the README tells the owner to set.
// A mismatch means production builds on a Node that CI never tested. Pure Node: reads README.md, .nvmrc, package.json.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const major = (v) => Number(/^v?(\d+)/.exec(String(v).trim())?.[1]);

/** The major of the `NODE_VERSION` build variable the README sets for Workers Builds (null when absent). */
export function readmeNodeMajor(readme) {
  const m = /Build variable: `NODE_VERSION` = `(\d+)(?:\.\d+){0,2}`/.exec(readme);
  return m ? Number(m[1]) : null;
}

/** Does `engines.node` (only `>=X[.Y[.Z]]` is supported; anything else fails loudly) admit Node `v` (`24` = 24.0.0)? */
export function enginesAdmits(range, v) {
  const m = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(String(range).trim());
  if (!m) throw new Error(`unsupported engines.node range '${range}': extend enginesAdmits()`);
  const min = [m[1], m[2] ?? 0, m[3] ?? 0].map(Number);
  const got = String(v).trim().replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const a = got[i] ?? 0;
    if (a !== min[i]) return a > min[i];
  }
  return true;
}

describe("Node parity: README Workers Builds NODE_VERSION == .nvmrc == engines", () => {
  const nvmrc = read(".nvmrc");
  const pkg = JSON.parse(read("package.json"));
  test("README tells Workers Builds the same Node major as .nvmrc (CI)", () => {
    const r = readmeNodeMajor(read("README.md"));
    assert.ok(r !== null, "README has no `Build variable: `NODE_VERSION` = `<n>`` line");
    assert.equal(r, major(nvmrc), `README NODE_VERSION ${r} != .nvmrc ${nvmrc.trim()}`);
  });
  test("package.json engines.node admits the .nvmrc Node", () => {
    assert.equal(enginesAdmits(pkg.engines?.node, nvmrc), true, `engines.node '${pkg.engines?.node}' does not admit ${nvmrc.trim()}`);
  });
  test("falsified: a README on another major, a missing line, a too-old or unsupported engines range are flagged", () => {
    assert.equal(readmeNodeMajor("   - Build variable: `NODE_VERSION` = `22`"), 22);
    assert.notEqual(readmeNodeMajor("   - Build variable: `NODE_VERSION` = `22`"), major("24"));
    assert.equal(readmeNodeMajor("no variable here"), null);
    assert.equal(readmeNodeMajor("   - Build variable: `NODE_VERSION` = `24.1.0`"), 24);
    assert.equal(enginesAdmits(">=22.23.4", "24"), true);
    assert.equal(enginesAdmits(">=22.23.4", "22.23.3"), false);
    assert.equal(enginesAdmits(">=22.23.4", "22.23.4"), true);
    assert.equal(enginesAdmits(">=25", "24"), false);
    assert.throws(() => enginesAdmits("^22", "24"), /unsupported/);
  });
});
