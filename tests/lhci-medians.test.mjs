// scripts/ci/lhci-medians.mjs (phase 073): prints the per-URL median of the lhci runs in the CI log. Fixture LHRs in a temp dir, no network, no server.
//   - median maths per URL (odd and even run counts, URLs never mixed)
//   - robustness: the CI step runs with `if: always()`, so a missing/empty .lighthouseci or an LHR without an audit must not crash the step
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";

const SCRIPT = join(ROOT, "scripts/ci/lhci-medians.mjs");
const run = (dir) => spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
const lhr = (path, { lcp, cls = 0, tbt = 0, perf = 1, omit = [] }) => {
  const audits = { "largest-contentful-paint": { numericValue: lcp }, "cumulative-layout-shift": { numericValue: cls }, "total-blocking-time": { numericValue: tbt } };
  for (const k of omit) delete audits[k];
  return { finalDisplayedUrl: `http://localhost${path}`, audits, categories: { performance: { score: perf } } };
};
let root;
const fixture = (name, reports) => {
  const dir = join(root, name);
  mkdirSync(dir);
  reports.forEach((r, i) => writeFileSync(join(dir, `lhr-${i}.json`), JSON.stringify(r)));
  return dir;
};
before(() => (root = mkdtempSync(join(tmpdir(), "lhci-medians-"))));
after(() => rmSync(root, { recursive: true, force: true }));

describe("lhci-medians: per-URL medians", () => {
  test("odd run count: the middle LCP; URLs are not mixed; CLS, TBT and perf score are medians too", () => {
    const dir = fixture("odd", [
      lhr("/index.html", { lcp: 1900, cls: 0.001, tbt: 10, perf: 0.97 }),
      lhr("/index.html", { lcp: 1700, cls: 0.003, tbt: 30, perf: 0.99 }),
      lhr("/index.html", { lcp: 2500, cls: 0.002, tbt: 20, perf: 0.95 }),
      lhr("/privacy.html", { lcp: 800, cls: 0, tbt: 0, perf: 1 }),
    ]);
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    const idx = r.stdout.split("\n").find((l) => l.startsWith("/index.html"));
    assert.ok(idx, r.stdout);
    assert.deepEqual(idx.trim().split(/\s+/).slice(0, 6), ["/index.html", "3", "1900", "0.0020", "20", "97"]);
    const priv = r.stdout.split("\n").find((l) => l.startsWith("/privacy.html"));
    assert.deepEqual(priv.trim().split(/\s+/).slice(0, 3), ["/privacy.html", "1", "800"]);
    assert.match(r.stdout, /lhci medians over 4 runs \(2 urls\)/);
  });
  test("even run count: the mean of the two middle LCPs", () => {
    const dir = fixture("even", [lhr("/a.html", { lcp: 1000 }), lhr("/a.html", { lcp: 2000 }), lhr("/a.html", { lcp: 5000 }), lhr("/a.html", { lcp: 1800 })]);
    const row = run(dir).stdout.split("\n").find((l) => l.startsWith("/a.html"));
    assert.equal(row.trim().split(/\s+/)[2], "1900");
  });
  test("the lcp runs are listed so a flaky outlier is visible in the log", () => {
    const dir = fixture("runs", [lhr("/a.html", { lcp: 1804 }), lhr("/a.html", { lcp: 1806 }), lhr("/a.html", { lcp: 1805 })]);
    assert.match(run(dir).stdout, /lcp runs: 1804 \/ 1806 \/ 1805/);
  });
});

// EXPECTED RED until website-dev hardens the script (open LOW + INFO of phase 073).
describe("lhci-medians: never turns a missing report into a crash (the CI step is `if: always()`)", () => {
  test("missing .lighthouseci directory: exit 0 and a clear «no lhci reports» message", () => {
    const r = run(join(root, "does-not-exist"));
    assert.equal(r.status, 0, `crashed: ${r.stderr.split("\n").slice(0, 3).join(" | ")}`);
    assert.match(r.stdout + r.stderr, /no lhci reports/i);
  });
  test("empty .lighthouseci directory: exit 0 and the same message", () => {
    const dir = join(root, "empty");
    mkdirSync(dir);
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout + r.stderr, /no lhci reports/i);
  });
  test("an LHR without one audit (e.g. a failed run has no LCP): exit 0, the other URLs are still printed", () => {
    const dir = fixture("missing-audit", [lhr("/bad.html", { lcp: 1, omit: ["largest-contentful-paint"] }), lhr("/good.html", { lcp: 1234 })]);
    const r = run(dir);
    assert.equal(r.status, 0, `crashed: ${r.stderr.split("\n").slice(0, 3).join(" | ")}`);
    assert.match(r.stdout, /\/good\.html\s+1\s+1234/);
  });
});
