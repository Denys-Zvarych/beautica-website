// scripts/ci/lhci-subset.mjs (CI pass 2): the per-shard lhci config. Pure Node on the real lighthouserc.json: no server, no build, no browser.
//   - shards are disjoint and their union is the input (every URL is measured exactly once)
//   - a URL always lands on the same shard whatever else changed (round-robin by position over the FULL list)
//   - only collect.url changes: assertMatrix, runs and settings are byte-identical
//   - malformed input, or a URL that is not in the config, exits 1 (never reads as "nothing to measure")
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { subset } from "../scripts/ci/lhci-subset.mjs";

const SCRIPT = join(ROOT, "scripts/ci/lhci-subset.mjs");
const config = JSON.parse(readFileSync(join(ROOT, "lighthouserc.json"), "utf8"));
const all = config.ci.collect.url;
const path = (u) => new URL(u).pathname;
let dir;
before(() => (dir = mkdtempSync(join(tmpdir(), "lhci-subset-"))));
after(() => rmSync(dir, { recursive: true, force: true }));
const cli = (args, env = {}) => spawnSync(process.execPath, [SCRIPT, "--config", join(ROOT, "lighthouserc.json"), "--out", join(dir, "out.json"), ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

describe("lhci-subset: partition", () => {
  test("the 3 shards of `all` are disjoint and their union is the full URL list, each shard non-empty", () => {
    const parts = [1, 2, 3].map((shard) => subset(config, { shard, of: 3, urls: "all" }).urls);
    assert.deepEqual([...parts.flat()].sort(), [...all].sort());
    assert.equal(new Set(parts.flat()).size, all.length, "disjoint");
    for (const p of parts) assert.ok(p.length >= 5 && p.length <= 6, `shard of ${p.length}`);
  });
  test("round-robin by POSITION over the full list: url i is on shard (i mod 3) + 1, and stays there when the selection narrows", () => {
    all.forEach((u, i) => {
      const home = (i % 3) + 1;
      for (const shard of [1, 2, 3]) {
        const r = subset(config, { shard, of: 3, urls: path(u) });
        assert.deepEqual(r.urls, shard === home ? [u] : [], `${path(u)} on shard ${shard}`);
        assert.equal(r.empty, shard !== home);
      }
    });
  });
  test("a subset selection is intersected with the shard: the union over the shards is exactly the selection", () => {
    const sel = [all[0], all[4], all[9], all[15]].map(path);
    const got = [1, 2, 3].flatMap((shard) => subset(config, { shard, of: 3, urls: sel.join(" ") }).urls);
    assert.deepEqual(got.map(path).sort(), [...sel].sort());
  });
  test("`none` -> every shard empty (no config written); `all` -> no shard empty", () => {
    for (const shard of [1, 2, 3]) {
      assert.deepEqual(subset(config, { shard, of: 3, urls: "none" }), { config: null, urls: [], empty: true });
      assert.equal(subset(config, { shard, of: 3, urls: "all" }).empty, false);
    }
  });
});

describe("lhci-subset: the config is otherwise untouched", () => {
  test("assertMatrix, numberOfRuns, settings, upload are identical; an assertMatrix entry matching no URL of the shard stays (lhci ignores it)", () => {
    const r = subset(config, { shard: 1, of: 3, urls: all.slice(0, 1).map(path).join(" ") });
    assert.deepEqual(r.config.ci.assert, config.ci.assert);
    assert.equal(r.config.ci.collect.numberOfRuns, 3);
    assert.deepEqual(r.config.ci.collect.settings, config.ci.collect.settings);
    assert.equal(r.config.ci.collect.staticDistDir, config.ci.collect.staticDistDir);
    assert.deepEqual(r.config.ci.upload, config.ci.upload);
    assert.equal(r.config.ci.collect.url.length, 1);
    assert.ok(r.config.ci.assert.assertMatrix.length > 1, "the other blocks match no URL here");
  });
});

describe("lhci-subset: malformed input exits 1", () => {
  test("a URL path that is not in the config", () => {
    const r = cli(["--shard", "1", "--of", "3", "--urls", "/nope.html"]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not in the lighthouse config/);
    assert.equal(cli(["--shard", "1", "--of", "3", "--urls", "/privacy.html /nope.html"]).status, 1);
  });
  test("bad shard / of / urls arguments, a missing or empty config", () => {
    for (const a of [["--shard", "0", "--of", "3"], ["--shard", "4", "--of", "3"], ["--shard", "x", "--of", "3"], ["--shard", "1", "--of", "0"], ["--of", "3"], ["--shard", "1"]]) assert.equal(cli([...a, "--urls", "all"]).status, 1, a.join(" "));
    assert.equal(cli(["--shard", "1", "--of", "3"]).status, 1, "--urls missing");
    assert.equal(cli(["--shard", "1", "--of", "3", "--urls", "../etc/passwd x"]).status, 1);
    const bad = join(dir, "bad.json");
    writeFileSync(bad, '{"ci":{"collect":{"url":[]}}}');
    assert.equal(spawnSync(process.execPath, [SCRIPT, "--config", bad, "--shard", "1", "--of", "3", "--urls", "all"], { encoding: "utf8" }).status, 1);
    assert.equal(spawnSync(process.execPath, [SCRIPT, "--config", join(dir, "missing.json"), "--shard", "1", "--of", "3", "--urls", "all"], { encoding: "utf8" }).status, 1);
  });
});

describe("lhci-subset: the CLI (what the lighthouse legs run)", () => {
  test("writes the config and `empty=false` to $GITHUB_OUTPUT; an empty shard writes no config and `empty=true`", () => {
    const out = join(dir, "gh-out");
    writeFileSync(out, "");
    const r = cli(["--shard", "1", "--of", "3", "--urls", "all"], { GITHUB_OUTPUT: out });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(out, "utf8"), /^empty=false$/m);
    assert.equal(JSON.parse(readFileSync(join(dir, "out.json"), "utf8")).ci.collect.url.length, subset(config, { shard: 1, of: 3, urls: "all" }).urls.length);
    rmSync(join(dir, "out.json"));
    writeFileSync(out, "");
    const e = cli(["--shard", "2", "--of", "3", "--urls", "none"], { GITHUB_OUTPUT: out });
    assert.equal(e.status, 0, e.stderr);
    assert.match(readFileSync(out, "utf8"), /^empty=true$/m);
    assert.equal(existsSync(join(dir, "out.json")), false, "no config for an empty shard");
  });
});
