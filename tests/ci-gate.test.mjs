// Phase 055 TC-2 (meta): the `CI Gate` decision table (scripts/ci/gate.mjs). The gate is the only required check, so a skipped or failed
// piece of required work must never read green. Pure Node: no server, no build.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { evaluate } from "../scripts/ci/gate.mjs";
import { ROOT } from "./helpers/env.mjs";
import { join } from "node:path";

const FULL = { run_e2e: "true", run_e2e_booking: "true", run_lighthouse: "true", e2e_scope: "all", lh_urls: "all", lh_admin: "true" };
const needs = ({ heavy = "true", reason = "site-files", changes = "success", site = "success", responsive = "success", lint = "success", e2e = "success", e2e_booking = "success", lighthouse = "success", out = FULL } = {}) => ({
  changes: { result: changes, outputs: { heavy, reason, ...out } },
  site: { result: site, outputs: {} },
  responsive: { result: responsive, outputs: {} },
  lint: { result: lint, outputs: {} },
  e2e: { result: e2e, outputs: {} },
  e2e_booking: { result: e2e_booking, outputs: {} },
  lighthouse: { result: lighthouse, outputs: {} },
});
/** Nothing needed: allowlist / draft / a diff that touches no heavy area. */
const NONE = { run_e2e: "false", run_e2e_booking: "false", run_lighthouse: "false", e2e_scope: "all", lh_urls: "none", lh_admin: "false" };
const SKIP = { e2e: "skipped", e2e_booking: "skipped", lighthouse: "skipped" };
const calls = [];
const live = (v) => () => (calls.push(v), v);
const boom = () => { throw new Error("gh: HTTP 502"); };
const run = (n, getLiveDraft = live("false")) => evaluate({ needs: n, getLiveDraft });
const failsWith = (r, re) => (assert.equal(r.ok, false), assert.ok(r.errors.some((e) => re.test(e)), `${re} not in ${JSON.stringify(r.errors)}`));

describe("TC-2 gate table", () => {
  test("all jobs green with heavy=true -> pass", () => assert.deepEqual(run(needs()), { ok: true, errors: [] }));
  test("heavy=true + e2e skipped -> FAIL (a broken `if:` must not pass silently)", () => failsWith(run(needs({ e2e: "skipped" })), /e2e is needed .* but is 'skipped'/));
  test("heavy=true + each heavy job skipped, one at a time -> FAIL", () => {
    for (const j of ["e2e", "e2e_booking", "lighthouse"]) failsWith(run(needs({ [j]: "skipped" })), new RegExp(`${j} is needed .* but is 'skipped'`));
  });
  test("heavy=false allowlist + all heavy skipped + site success -> pass", () => assert.equal(run(needs({ heavy: "false", reason: "allowlist", out: NONE, ...SKIP })).ok, true));
  test("heavy=false allowlist but site failed / skipped -> FAIL (site is always required)", () => {
    failsWith(run(needs({ heavy: "false", reason: "allowlist", out: NONE, site: "failure", ...SKIP })), /site/);
    failsWith(run(needs({ heavy: "false", reason: "allowlist", out: NONE, site: "skipped", ...SKIP })), /site must succeed/);
  });
  test("draft deferral -> FAIL `DEFERRED: draft` when the live PR is a draft", () => {
    const r = run(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), live("true"));
    assert.deepEqual(r, { ok: false, errors: ["DEFERRED: draft"] });
  });
  test("deferral + live .draft=false -> FAIL `STALE DEFERRED`", () => failsWith(run(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), live("false")), /^STALE DEFERRED/));
  test("deferral + empty live answer -> FAIL `STALE DEFERRED` (fail closed)", () => failsWith(run(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), live("")), /^STALE DEFERRED/));
  test("deferral + API error -> FAIL `STALE DEFERRED` (fail closed)", () => {
    const r = run(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), boom);
    failsWith(r, /^STALE DEFERRED: the live draft check failed/);
    assert.equal(r.errors.some((e) => e === "DEFERRED: draft"), false);
  });
  test("empty / missing / unknown `heavy` output is treated as heavy=true", () => {
    for (const heavy of ["", undefined, "maybe", "FALSE"]) failsWith(run(needs({ heavy, out: {}, e2e: "skipped" })), /e2e is needed/);
    const n = needs({ e2e: "skipped" });
    delete n.changes.outputs;
    failsWith(run(n), /e2e is needed/);
  });
  test("heavy=false with an unknown or empty reason -> FAIL", () => {
    for (const reason of ["", "site-files", "whatever", undefined, "promotion"]) failsWith(run(needs({ heavy: "false", reason, out: NONE, ...SKIP })), /unknown/);
  });
  test("any failure or cancellation -> FAIL, for every job", () => {
    for (const j of ["changes", "site", "responsive", "lint", "e2e", "e2e_booking", "lighthouse"])
      for (const r of ["failure", "cancelled"]) failsWith(run(needs({ [j]: r })), new RegExp(`${j}: ${r}`));
  });
  test("`site`, `responsive` and `lint` must succeed: failed, cancelled, skipped (without the matching false flag) or missing -> FAIL, also when only docs changed", () => {
    for (const j of ["site", "responsive", "lint"]) {
      for (const b of ["failure", "cancelled", "skipped"]) failsWith(run(needs({ [j]: b, heavy: "false", reason: "allowlist", out: NONE, ...SKIP })), new RegExp(j));
      const n = needs(); delete n[j];
      failsWith(run(n), new RegExp(`${j}: result missing`));
    }
  });
  test("responsive / lint skipped with the matching classifier output 'false' -> pass; skipped with 'true', another value or a missing output -> FAIL", () => {
    for (const [j, key] of [["responsive", "dist_relevant"], ["lint", "lint_relevant"]]) {
      const ok = run(needs({ [j]: "skipped", out: { ...FULL, [key]: "false" } }));
      assert.deepEqual(ok, { ok: true, errors: [] }, j);
      for (const v of ["true", "", "FALSE", "maybe", undefined]) failsWith(run(needs({ [j]: "skipped", out: { ...FULL, [key]: v } })), new RegExp(`${j} must succeed .*skipped only when ${key}`));
      failsWith(run(needs({ [j]: "skipped" })), new RegExp(`${j} must succeed`)); // output missing (old base classifier)
      failsWith(run(needs({ [j]: "skipped", out: { ...FULL, [key === "dist_relevant" ? "lint_relevant" : "dist_relevant"]: "false" } })), new RegExp(`${j} must succeed`)); // the OTHER job's flag does not count
      failsWith(run(needs({ [j]: "failure", out: { ...FULL, [key]: "false" } })), new RegExp(`${j}: failure`)); // a flag never excuses a failure
    }
  });
  test("docs-only allowlist PR: responsive + lint skipped with both flags false, heavy skipped -> pass", () =>
    assert.equal(run(needs({ heavy: "false", reason: "allowlist", out: { ...NONE, dist_relevant: "false", lint_relevant: "false" }, responsive: "skipped", lint: "skipped", ...SKIP })).ok, true));
  test("responsive failed -> FAIL (it is required like `site`)", () => failsWith(run(needs({ responsive: "failure" })), /responsive: failure/));
  test("a heavy job that is not needed may be skipped OR succeeded (matrix legs that exit early are green)", () => {
    const n = needs({ heavy: "true", reason: "selective", out: { ...FULL, run_lighthouse: "false", lh_urls: "none" }, lighthouse: "skipped" });
    assert.deepEqual(run(n), { ok: true, errors: [] });
    n.lighthouse.result = "success";
    assert.deepEqual(run(n), { ok: true, errors: [] });
  });
  test("a not-needed job that FAILED still fails the gate", () => failsWith(run(needs({ heavy: "true", reason: "selective", out: { ...FULL, run_lighthouse: "false" }, lighthouse: "failure" })), /lighthouse: failure/));
  test("a needed job that is skipped -> FAIL: e2e, and e2e_booking, when the run_* output says true", () => {
    for (const j of ["e2e", "e2e_booking"]) failsWith(run(needs({ heavy: "true", reason: "selective", out: { ...FULL, e2e_scope: "pages" }, [j]: "skipped" })), new RegExp(`${j} is needed`));
  });
  test("run_<job> missing + heavy=true + the job skipped -> FAIL (an old base classifier wrote no run_*: fail open)", () => {
    for (const j of ["e2e", "e2e_booking", "lighthouse"]) failsWith(run(needs({ heavy: "true", reason: "site-files", out: {}, [j]: "skipped" })), new RegExp(`${j} is needed`));
  });
  test("run_<job> missing + heavy=false (old allowlist row) + skipped -> pass", () => assert.equal(run(needs({ heavy: "false", reason: "allowlist", out: {}, ...SKIP })).ok, true));
  test("run_<job> = a value other than true/false ('maybe', 'TRUE') counts as needed", () => {
    for (const v of ["maybe", "TRUE", "1"]) failsWith(run(needs({ heavy: "true", reason: "selective", out: { ...FULL, run_lighthouse: v }, lighthouse: "skipped" })), /lighthouse is needed/);
  });
  test("full-ci / promotion / classifier-error / empty-diff / unknown-base with a narrowed output -> FAIL (a full run is never narrowed)", () => {
    for (const reason of ["full-ci", "promotion", "classifier-error", "empty-diff", "unknown-base"]) {
      failsWith(run(needs({ reason, out: { ...FULL, run_lighthouse: "false" }, lighthouse: "skipped" })), /means a full run/);
      for (const bad of [{ e2e_scope: "pages" }, { lh_urls: "/privacy.html" }, { lh_admin: "false" }, { run_e2e_booking: "false" }]) failsWith(run(needs({ reason, out: { ...FULL, ...bad } })), /means a full run/);
      assert.equal(run(needs({ reason })).ok, true, reason);
    }
  });
  test("a skipped job with a reason outside draft|allowlist|selective -> FAIL", () => {
    for (const reason of ["site-files", "full-ci", "promotion", "weird"]) failsWith(run(needs({ reason, out: { ...FULL, run_lighthouse: "false" }, lighthouse: "skipped" })), /unknown|means a full run/);
  });
  test("a failed heavy leg or a cancelled one reaches the gate as failure / cancelled of the matrix aggregate -> FAIL", () => {
    for (const r of ["failure", "cancelled"]) failsWith(run(needs({ lighthouse: r })), new RegExp(`lighthouse: ${r}`));
  });
  test("a failed `changes` job never passes even though the heavy jobs were skipped with it", () => failsWith(run(needs({ changes: "failure", heavy: "false", reason: "allowlist", e2e: "skipped", e2e_booking: "skipped", lighthouse: "skipped" })), /changes must succeed/));
  test("missing, null or garbage `needs` -> FAIL", () => {
    for (const n of [undefined, null, {}, "x", { changes: {}, site: {} }]) assert.equal(run(n).ok, false);
  });
  test("the live draft lookup is made for a draft deferral only", () => {
    calls.length = 0;
    run(needs());
    run(needs({ heavy: "false", reason: "allowlist", out: NONE, ...SKIP }));
    assert.deepEqual(calls, []);
  });
});

describe("TC-2 the CLI (what the `ci-gate` job runs)", () => {
  const script = join(ROOT, "scripts/ci/gate.mjs");
  const cli = (n, env = {}) => spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH, NEEDS_JSON: typeof n === "string" ? n : JSON.stringify(n), ...env }, encoding: "utf8" });
  test("exit 0 on a green run, 1 on a failed one", () => {
    assert.equal(cli(needs()).status, 0);
    assert.equal(cli(needs({ lighthouse: "failure" })).status, 1);
  });
  test("exit 1 on missing or invalid NEEDS_JSON", () => {
    assert.equal(cli("{nope").status, 1);
    assert.equal(spawnSync(process.execPath, [script], { env: { PATH: process.env.PATH }, encoding: "utf8" }).status, 1);
  });
  test("a draft deferral exits 1 even when `gh` is unavailable (fail closed, message STALE DEFERRED)", () => {
    const r = cli(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), { PR_NUMBER: "12", GITHUB_REPOSITORY: "o/r", PATH: "/nonexistent" });
    assert.equal(r.status, 1);
    assert.match(r.stderr + r.stdout, /STALE DEFERRED/);
  });
  test("an invalid PR number fails closed too", () => {
    const r = cli(needs({ heavy: "false", reason: "draft", out: NONE, ...SKIP }), { PR_NUMBER: "12; rm", GITHUB_REPOSITORY: "o/r" });
    assert.equal(r.status, 1);
    assert.match(r.stderr + r.stdout, /STALE DEFERRED/);
  });
});

describe("no label mirror path (cycle 3: `labeled` is not a trigger, so the gate never reads earlier check runs)", () => {
  test("gate.mjs has no mirror / label-event code and no check-runs lookup", async () => {
    const src = (await import("node:fs")).readFileSync(join(ROOT, "scripts/ci/gate.mjs"), "utf8");
    assert.ok(!/mirrorLatest|isNoopLabelEvent|check-runs|EVENT_ACTION|LABEL_NAME/.test(src));
  });
  test("a stray label-event environment changes nothing: an all-green run passes, a failed one fails", () => {
    const script = join(ROOT, "scripts/ci/gate.mjs");
    const env = { PATH: process.env.PATH, EVENT_ACTION: "labeled", LABEL_NAME: "bug" };
    assert.equal(spawnSync(process.execPath, [script], { env: { ...env, NEEDS_JSON: JSON.stringify(needs()) }, encoding: "utf8" }).status, 0);
    assert.equal(spawnSync(process.execPath, [script], { env: { ...env, NEEDS_JSON: JSON.stringify(needs({ e2e: "failure" })) }, encoding: "utf8" }).status, 1);
  });
});
