// Phase 055 TC-7 / TC-9 / TC-10 (meta): the CI safety net itself must not erode. Reads .github/workflows/*.yml, scripts/, tests/ only; needs no server and no build.
//   TC-7  every job of every workflow runs on the fork-guarded runner expression (fork PRs never reach a self-hosted runner)
//   TC-9  Lighthouse budgets/runs and the step lists of the heavy jobs are byte-pinned
//   TC-10 every tests/*.test.mjs is executed by some job
//   + the gate wiring: heavy jobs need `changes`, `CI Gate` needs everything and always runs, the scripts come from the base branch
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";
import { classify } from "../scripts/ci/classify-changes.mjs";
import { evaluate } from "../scripts/ci/gate.mjs";

const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const sha = (t) => createHash("sha256").update(t).digest("hex");
const workflows = readdirSync(join(ROOT, ".github/workflows")).filter((f) => /\.ya?ml$/i.test(f)).sort();
const wf = Object.fromEntries(workflows.map((f) => [f, read(`.github/workflows/${f}`)]));
const ci = wf["ci.yml"];
const pkg = JSON.parse(read("package.json"));

/** THE runner expression (byte for byte; owner rule 2026-11-27, M566/B567/W055). */
const RUNS_ON = "runs-on: ${{ (github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository) && vars.CI_RUNNER_LINUX || 'ubuntu-latest' }}";
const code = (text) => text.split("\n").filter((l) => !/^\s*#/.test(l));

/** Offences of one workflow text: a job without the exact runs-on line, or a runner label spelled anywhere else. */
function runsOnOffences(text) {
  const lines = code(text);
  const out = [];
  let inJobs = false;
  let job = null;
  const jobs = [];
  for (const l of lines) {
    if (/^jobs:\s*$/.test(l)) { inJobs = true; continue; }
    if (/^\S/.test(l)) inJobs = false;
    if (!inJobs) continue;
    const m = /^  ([\w-]+):\s*$/.exec(l);
    if (m) { job = { id: m[1], runsOn: [] }; jobs.push(job); continue; }
    if (job && /^    runs-on\s*:/.test(l)) job.runsOn.push(l.trimEnd());
  }
  if (!jobs.length) out.push("no jobs found");
  for (const j of jobs) {
    if (j.runsOn.length !== 1) out.push(`${j.id}: ${j.runsOn.length} runs-on lines`);
    else if (j.runsOn[0] !== `    ${RUNS_ON}`) out.push(`${j.id}: runs-on is not the fork-guarded expression: ${j.runsOn[0].trim()}`);
  }
  for (const l of lines) if (l.trim() !== RUNS_ON && /ubuntu-|self-hosted|windows-|macos-|vars\.CI_RUNNER_|\brunner\.labels/i.test(l) && /runs-on|labels|CI_RUNNER/.test(l)) out.push(`runner label outside the expression: ${l.trim()}`);
  return out;
}

describe("TC-7 every job runs on the fork-guarded runner expression (Q9)", () => {
  test("found the four workflows", () => assert.deepEqual(workflows, ["ci.yml", "gitleaks.yml", "post-deploy-smoke.yml", "promotion-source.yml", "scripts-macos.yml"]));
  // promotion-source.yml is the one pull_request_target workflow: it is literal hosted (tested below), not guarded.
  // NARROW EXEMPTION: post-deploy-smoke.yml has no pull_request trigger (push to main / schedule / manual), so no fork can reach it and it runs on a literal hosted runner.
  // Any workflow with a pull_request / pull_request_target trigger stays on the guarded expression (or, for the guard workflow, the literal above).
  const hasPrTrigger = (text) => /^\s+pull_request(_target)?\s*:|^on:.*pull_request/m.test(code(text).join("\n"));
  const NO_PR_EXEMPT = ["post-deploy-smoke.yml"];
  for (const f of workflows.filter((x) => x !== "promotion-source.yml" && x !== "scripts-macos.yml" && !NO_PR_EXEMPT.includes(x))) test(`${f}: every job has exactly the fork-guarded runs-on, no hard-coded label`, () => assert.deepEqual(runsOnOffences(wf[f]), []));
  test("the runs-on exemption applies only to workflows WITHOUT a PR trigger: each exempt workflow has none and runs `ubuntu-latest`; every PR-triggered workflow is guarded (falsified)", () => {
    for (const f of NO_PR_EXEMPT) {
      assert.ok(!hasPrTrigger(wf[f]), `${f} has a PR trigger: it may not use the exemption`);
      assert.match(code(wf[f]).join("\n"), /^    runs-on: ubuntu-latest$/m, f);
      assert.ok(!/vars\.|self-hosted/.test(code(wf[f]).filter((l) => /runs-on/.test(l)).join("\n")), `${f}: no repo variable or self-hosted runner`);
    }
    for (const f of workflows.filter((x) => hasPrTrigger(wf[x]) && x !== "promotion-source.yml")) assert.ok(!NO_PR_EXEMPT.includes(f), `${f} has a PR trigger and is exempt`);
    assert.ok(hasPrTrigger(wf["post-deploy-smoke.yml"].replace("push:", "pull_request:\n    branches: [dev]\n  push:")), "adding a PR trigger to the smoke workflow is detected (the exemption would then fail)");
    assert.ok(hasPrTrigger(wf["ci.yml"]) && hasPrTrigger(wf["gitleaks.yml"]), "the PR workflows are recognised");
  });
  // scripts-macos.yml (phase 659b) is the one macOS job: a literal GitHub-hosted `macos-15` (a self-hosted Linux runner cannot prove BSD userland), PR-triggered, so fork PRs are kept out by
  // a job-level `if` on the head repo instead of the runner expression (same condition as ci.yml's).
  test("scripts-macos.yml: literal `runs-on: macos-15`, no repo variable / self-hosted, fork PRs skipped by the job `if` (falsified)", () => {
    const t = code(wf["scripts-macos.yml"]).join("\n");
    assert.match(t, /^    runs-on: macos-15$/m);
    assert.ok(!/vars\.|self-hosted/.test(t.split("\n").filter((l) => /runs-on/.test(l)).join("\n")));
    assert.match(t, /^    if: github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.head\.repo\.full_name == github\.repository$/m);
    assert.doesNotMatch(t.replace("github.event.pull_request.head.repo.full_name == github.repository", "true"), /head\.repo\.full_name == github\.repository/, "the fork guard is what the regex found");
  });
  // R38/R39/R40: the macOS job's path filter lists every file its steps read (falsified).
  test("scripts-macos.yml: pull_request.paths lists the inputs of the tests it runs (R38/R39, falsified)", () => {
    const paths = (text) => {
      const c = code(text);
      const i = c.findIndex((l) => /^ {2}pull_request:\s*$/.test(l));
      const out = [];
      for (let k = i + 2; i >= 0 && k < c.length && /^ {6}- /.test(c[k]); k++) out.push(c[k].replace(/^ {6}- '?|'?\s*$/g, ""));
      return out;
    };
    const need = [".github/workflows/promotion-source.yml", "scripts/.bash32_manifest", "scripts/_portable.sh", "scripts/forbid_gnu_only.sh", "scripts/forbid_pull_request_target_outside_promotion.sh", ".github/workflows/scripts-macos.yml"];
    const missing = (text) => need.filter((p) => !paths(text).includes(p));
    assert.deepEqual(missing(wf["scripts-macos.yml"]), []);
    assert.deepEqual(missing(wf["scripts-macos.yml"].replace("      - '.github/workflows/promotion-source.yml'\n", "")), [".github/workflows/promotion-source.yml"], "dropping an input is detected");
    assert.deepEqual(missing(wf["scripts-macos.yml"].replace("      - 'scripts/.bash32_manifest'\n", "")), ["scripts/.bash32_manifest"], "dropping the manifest is detected");
    assert.doesNotMatch(wf["scripts-macos.yml"], /monthly cron catches drift|\(drift outside the filter\)/, "no cron-as-coverage rationale (R38e)");
  });
  test("promotion-source.yml: literal `runs-on: ubuntu-latest` (a pull_request_target job must never see a repo variable or a self-hosted runner)", () => {
    assert.match(code(wf["promotion-source.yml"]).join("\n"), /^    runs-on: ubuntu-latest$/m);
  });
  test("ANY workflow with a pull_request_target trigger has no `vars.` / self-hosted in a runs-on line (falsified)", () => {
    const bad = (text) => {
      const c = code(text).join("\n");
      if (!/^\s+pull_request_target\s*:/m.test(c) && !/^on:.*pull_request_target/m.test(c)) return [];
      return c.split("\n").filter((l) => /^\s+runs-on\s*:/.test(l) && (/vars\./.test(l) || /self-hosted|\brunner\.labels|\[/.test(l)));
    };
    for (const f of workflows) assert.deepEqual(bad(wf[f]), [], f);
    const pr = wf["promotion-source.yml"];
    assert.ok(/pull_request_target/.test(pr), "the guard workflow really is pull_request_target");
    assert.ok(bad(pr.replace("runs-on: ubuntu-latest", RUNS_ON)).length > 0, "the fork-guarded expression is flagged");
    assert.ok(bad(pr.replace("runs-on: ubuntu-latest", "runs-on: ${{ vars.X }}")).length > 0, "bare vars flagged");
    assert.ok(bad(pr.replace("runs-on: ubuntu-latest", "runs-on: self-hosted")).length > 0, "self-hosted flagged");
    assert.ok(bad(wf["ci.yml"].replace("pull_request:", "pull_request_target:")).length > 0, "a ci.yml turned pull_request_target is flagged");
  });
  test("ci.yml carries the expression on all eight jobs", () => assert.equal(ci.split(`    ${RUNS_ON}\n`).length - 1, 8));
  test("falsified: the checker flags an unguarded, hard-coded, self-hosted or bare-variable job", () => {
    const good = wf["ci.yml"];
    assert.deepEqual(runsOnOffences(good), []);
    const one = `    ${RUNS_ON}`;
    assert.ok(runsOnOffences(good.replace(one, "    runs-on: ubuntu-latest")).length > 0, "ubuntu-latest literal");
    assert.ok(runsOnOffences(good.replace(one, "    runs-on: self-hosted")).length > 0, "self-hosted literal");
    assert.ok(runsOnOffences(good.replace(one, "    runs-on: ${{ vars.CI_RUNNER_LINUX || 'ubuntu-latest' }}")).length > 0, "no fork guard");
    assert.ok(runsOnOffences(good.replace(one, "    runs-on: ${{ vars.CI_RUNNER_LINUX }}")).length > 0, "bare var");
    assert.ok(runsOnOffences(good.replace(one, one.replace("== github.repository", "!= github.repository"))).length > 0, "guard inverted");
    assert.ok(runsOnOffences(good.replace(one, "")).length > 0, "missing runs-on");
    assert.ok(runsOnOffences(good.replace(one, `${one}\n    runs-on: ubuntu-latest`)).length > 0, "second runs-on");
    assert.ok(runsOnOffences(good + "\n  extra:\n    steps: []\n").length > 0, "new job without runs-on");
    assert.ok(runsOnOffences(good + `\n  extra:\n    runs-on: [self-hosted, linux]\n`).length > 0, "label list");
  });
});

describe("workflow wiring: heavy jobs, the gate, triggers (Q1-Q4)", () => {
  const job = (text, id) => new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, "m").exec(text)?.[1];
  const head = (text, id) => (job(text, id) ?? "").split(/^    steps:/m)[0];
  const HEAVY = ["e2e", "e2e_booking", "lighthouse"];

  test("ci.yml: pull_request to dev/main with ready_for_review, NO labeled/unlabeled (full-ci applies on the next push or reopen; a re-run does not see it); no push, no paths filter (W10/W11)", () => {
    assert.match(ci, /^on:\n  pull_request:\n    branches: \[dev, main\]\n(    #.*\n)*    types: \[opened, synchronize, reopened, ready_for_review\]\n/m);
    assert.ok(!/labeled/.test(code(ci).join("\n")), "no label-event trigger or condition anywhere in ci.yml");
    assert.match(ci, /full-ci. label takes effect on the next push \(or close and reopen the PR\); a re-run reuses the old event\n    # payload and does not see a new label/);
    assert.match(read("README.md"), /takes effect on the next push \(or close and reopen the PR\); a re-run reuses the old event payload and does not see a new label/);
    assert.ok(!/^\s*push:/m.test(code(ci).join("\n")), "no push trigger");
    assert.ok(!/^\s+paths(-ignore)?:/m.test(code(ci).join("\n")), "a workflow-level paths filter would leave required checks pending");
  });
  test("concurrency: plain cancel-in-progress true (a new commit cancels the older run); the classifier reads labels + draft from the event", () => {
    assert.match(ci, /^concurrency:\n  group: ci-\$\{\{ github\.event\.pull_request\.number \}\}\n  cancel-in-progress: true\n/m);
    const c = job(ci, "changes");
    assert.match(c, /LABELS_JSON: \$\{\{ toJSON\(github\.event\.pull_request\.labels\.\*\.name\) \}\}/);
    assert.match(c, /DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}/);
  });
  test("full-ci on a draft or docs-only PR at push time -> heavy=true with every output full, and the gate then demands all three heavy jobs", () => {
    const FULL = { run_e2e: "true", run_e2e_booking: "true", run_lighthouse: "true", e2e_scope: "all", lh_urls: "all", lh_admin: "true" };
    for (const draft of [true, false]) {
      const r = classify({ baseRef: "dev", files: ["README.md"], draft, labels: ["full-ci"] });
      assert.deepEqual([r.heavy, r.reason], [true, "full-ci"]);
      assert.deepEqual([r.run_e2e, r.run_e2e_booking, r.run_lighthouse, r.e2e_scope, r.lh_urls, r.lh_admin], [true, true, true, "all", "all", true]);
    }
    const needs = (heavyResult) => ({ changes: { result: "success", outputs: { heavy: "true", reason: "full-ci", ...FULL } }, site: { result: "success" }, responsive: { result: "success" }, lint: { result: "success" }, e2e: { result: heavyResult }, e2e_booking: { result: heavyResult }, lighthouse: { result: heavyResult } });
    const never = () => { throw new Error("no live draft lookup for a full-ci run"); };
    assert.equal(evaluate({ needs: needs("success"), getLiveDraft: never }).ok, true);
    assert.equal(evaluate({ needs: needs("skipped"), getLiveDraft: never }).ok, false, "a skipped heavy job under full-ci must fail the gate");
  });
  test("the heavy jobs need `changes` only and use the FAIL-OPEN form `run_<job> != 'false' && heavy != 'false'` (a missing output, an old base classifier, runs everything)", () => {
    const RUN = { e2e: "run_e2e", e2e_booking: "run_e2e_booking", lighthouse: "run_lighthouse" };
    for (const j of HEAVY) {
      const h = head(ci, j);
      assert.match(h, /^    needs: \[changes\]$/m, j);
      assert.match(h, new RegExp(`^    if: needs\\.changes\\.outputs\\.${RUN[j]} != 'false' && needs\\.changes\\.outputs\\.heavy != 'false'$`, "m"), j);
    }
    // No `== 'true'` anywhere in an `if:` over the changes outputs: that form would skip a job when an output is missing.
    for (const l of code(ci)) if (/^\s+if:.*needs\.changes\.outputs/.test(l)) assert.ok(!/== 'true'/.test(l), l.trim());
  });
  test("`site` and `changes` have no needs and no job-level `if` (always run, in parallel); `changes` exposes heavy, reason, every selection output, dist_relevant and lint_relevant", () => {
    for (const id of ["site", "changes"]) assert.ok(!/^    (needs|if):/m.test(head(ci, id)), id);
    const c = job(ci, "changes");
    for (const o of ["heavy", "reason", "run_e2e", "run_e2e_booking", "run_lighthouse", "e2e_scope", "lh_urls", "lh_admin", "e2e_exclude", "dist_relevant", "lint_relevant"]) assert.match(c, new RegExp(`${o}: \\$\\{\\{ steps\\.classify\\.outputs\\.${o} \\}\\}`), o);
    assert.match(c, /fetch-depth: 0/);
  });
  test("`responsive` and `lint` are fail-open: needs changes, `if` is `!= 'false'` on their own flag (never `== 'true'`), so a missing output runs them", () => {
    for (const [id, flag] of [["responsive", "dist_relevant"], ["lint", "lint_relevant"]]) {
      const h = head(ci, id);
      assert.match(h, /^    needs: \[changes\]$/m, id);
      assert.deepEqual([...h.matchAll(/^    if: (.*)$/gm)].map((m) => m[1]), [`needs.changes.outputs.${flag} != 'false'`], id);
    }
  });
  test("`ci-gate` has only `if: always()`, no label env, and read-only permissions without `checks`", () => {
    const g = job(ci, "ci-gate");
    assert.deepEqual([...head(ci, "ci-gate").matchAll(/^    if: (.*)$/gm)].map((m) => m[1]), ["always()"]);
    assert.ok(!/EVENT_ACTION|LABEL_NAME|HEAD_SHA|checks:/.test(g));
  });
  test("`CI Gate`: display name, always(), needs exactly changes + site + responsive + lint + the three heavy jobs, never skippable", () => {
    const h = head(ci, "ci-gate");
    assert.match(h, /^    name: CI Gate$/m);
    assert.match(h, /^    if: always\(\)$/m);
    assert.match(h, /^    needs: \[changes, site, responsive, lint, e2e, e2e_booking, lighthouse\]$/m);
    assert.equal([...ci.matchAll(/^    name: CI Gate$/gm)].length, 1);
  });
  test("every job of ci.yml is accounted for: changes, site, responsive, lint, 3 heavy, CI Gate (no `build` job: every heavy job builds for itself)", () => assert.deepEqual([...ci.split("\njobs:\n")[1].matchAll(/^  ([\w-]+):\n/gm)].map((m) => m[1]).sort(), ["changes", "ci-gate", "e2e", "e2e_booking", "lighthouse", "lint", "responsive", "site"].sort()));
  test("the classifier AND the gate run from the BASE sha's whole scripts/ci/ directory (git archive; fail closed, no fallback to the PR's copy)", () => {
    for (const [id, file] of [["changes", "classify-changes"], ["ci-gate", "gate"]]) {
      const j = job(ci, id);
      assert.match(j, new RegExp(`git cat-file -e "\\$BASE_SHA:scripts/ci/${file}\\.mjs"`), id);
      assert.match(j, /git archive "\$BASE_SHA" scripts\/ci \| tar -x -C "\$d"/, `${id}: the whole scripts/ci/ directory comes from the base`);
      assert.match(j, new RegExp(`node "\\$d/scripts/ci/${file}\\.mjs"`), id);
      assert.doesNotMatch(j, /bootstrap|cp -r scripts\/ci/, `${id}: no fallback to the PR's own scripts/ci`);
      assert.doesNotMatch(j, /if git cat-file/, `${id}: the base check is not a branch`);
      assert.match(j, /exit 1/, `${id}: fails closed`);
    }
  });
  test("CI Gate checkout persists no credentials (no zizmor artipacked suppression anywhere)", () => {
    assert.match(job(ci, "ci-gate"), /checkout@[^\n]*\n\s+with:\n\s+persist-credentials: false/);
    assert.doesNotMatch(ci, /zizmor: ignore\[artipacked\]/);
  });
  test("every `matrix` job has fail-fast: false (one red leg must not hide the others)", () => {
    const matrixJobs = [...ci.split("\njobs:\n")[1].matchAll(/^  ([\w-]+):\n/gm)].map((m) => m[1]).filter((id) => /^    strategy:/m.test(job(ci, id)));
    assert.deepEqual(matrixJobs.sort(), ["e2e", "e2e_booking", "lighthouse", "responsive"]);
    for (const id of matrixJobs) assert.match(head(ci, id), /^    strategy:\n      fail-fast: false\n      matrix:\n        shard: \[[\w, -]+\]\n/m, id);
  });
  test("untrusted values reach the shell through env only (no ${{ }} inside run: bodies of the new jobs)", () => {
    for (const id of ["changes", "ci-gate"]) for (const m of job(ci, id).matchAll(/^        run: \|\n((?:          .*\n?)+)/gm)) assert.ok(!m[1].includes("${{"), `${id}: expression inside run`);
  });
  test("gate step env: needs, PR number and a read-only token; permissions stay read", () => {
    const g = job(ci, "ci-gate");
    assert.match(g, /NEEDS_JSON: \$\{\{ toJSON\(needs\) \}\}/);
    assert.match(g, /permissions:\n      contents: read\n      pull-requests: read\n/);
    assert.ok(!/write/.test(g.replace(/#.*$/gm, "")));
  });
  test("W4 (deferred): e2e workers stay at today's 2 until 10 green runs prove 4; run-tests.mjs reads TEST_CONCURRENCY, default 2", () => {
    const step = /run: npm test\n\s+env:\n([\s\S]*?)\n\n/.exec(ci)?.[1] ?? "";
    assert.match(step.replace(/^\s*#.*$/gm, ""), /^\s+TEST_CONCURRENCY: "2"$/m);
    assert.match(read("scripts/run-tests.mjs"), /let concurrency = Number\(process\.env\.TEST_CONCURRENCY \?\? 2\);/);
    assert.equal([...ci.matchAll(/TEST_CONCURRENCY/g)].length - [...ci.matchAll(/# .*TEST_CONCURRENCY/g)].length, 1, "set once, on the e2e npm test step");
  });
  test("W5: gitleaks has NO push trigger (rulesets block direct pushes); PR, weekly schedule and manual dispatch stay", () => {
    const g = code(wf["gitleaks.yml"]).join("\n");
    assert.doesNotMatch(g, /^  push:/m, "no push trigger: the rulesets force every change through a scanned PR");
    assert.match(g, /^  pull_request:\n    branches: \[main, dev\]/m);
    assert.match(g, /^  schedule:\n.*cron: '0 6 \* \* 1'/m);
    assert.match(g, /^  workflow_dispatch: \{\}/m);
    assert.match(g, /^    name: Scan for secrets$/m);
    assert.match(wf["gitleaks.yml"], /rulesets/i, "the note why there is no push trigger (rulesets) stays");
  });
  test("the required check names exist: `CI Gate`, `Scan for secrets`, `Promotion source (<base>)`", () => {
    assert.match(wf["promotion-source.yml"], /^    name: Promotion source \(\$\{\{ github\.event\.pull_request\.base\.ref \}\}\)$/m);
    assert.match(wf["gitleaks.yml"], /^    name: Scan for secrets$/m);
  });
});

describe("no build-once: every heavy job builds for itself, nothing is passed through an artifact", () => {
  const HEAVY_IDS = ["e2e", "e2e_booking", "lighthouse"];
  const job = (text, id) => new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, "m").exec(text)?.[1] ?? "";
  const uncommented = (t) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  test("there is no `build` job, no `needs: build` / `needs: [.., build]`, no download-artifact and no build.tar anywhere", () => {
    const c = uncommented(ci);
    assert.ok(!/^  build:/m.test(c), "a build job");
    assert.ok(!/needs:.*\bbuild\b/.test(c), "needs build");
    assert.ok(!/download-artifact|build\.tar|name: build\n/.test(c), "artifact hand-over");
  });
  test("e2e, e2e_booking, responsive and (non-empty) lighthouse legs run npm ci + npm run build themselves", () => {
    for (const id of [...HEAVY_IDS, "responsive"]) {
      const j = uncommented(job(ci, id));
      assert.match(j, /- run: npm ci\n/, id);
      assert.match(j, /- run: npm run build\n/, id);
    }
  });
  test("`site` keeps its own build (off the critical path, no needs)", () => assert.match(uncommented(job(ci, "site")), /run: npm run build/));
  test("`site` runs astro check; the workflow linters moved to the `lint` job", () => {
    const s = uncommented(job(ci, "site"));
    assert.match(s, /run: npm run check\n/);
    assert.ok(!/actionlint|zizmor|shellcheck/i.test(s), "site no longer lints workflows");
  });
  test("`lint` runs actionlint + zizmor from pinned, checksum-verified binaries; no node, no npm, no apt; contents: read only; shellcheck from the runner image, hard fail when absent", () => {
    const l = uncommented(job(ci, "lint"));
    const s = l;
    assert.ok(!/setup-node|npm |apt-get|sudo/.test(l), "no node, npm or apt in the lint job");
    assert.match(l, /^    permissions:\n      contents: read\n(?!      \w)/m);
    assert.match(l, /persist-credentials: false/);
    assert.match(l, /command -v shellcheck >\/dev\/null \|\| \{ echo "::error::shellcheck is required[^\n]*exit 1; \}/);
    assert.match(s, /ACTIONLINT_VERSION: "\d+\.\d+\.\d+"/);
    assert.match(s, /ZIZMOR_VERSION: "\d+\.\d+\.\d+"/);
    assert.equal([...s.matchAll(/_SHA256: [0-9a-f]{64}\n/g)].length, 2);
    assert.match(s, /sha256sum -c -/);
    assert.match(s, /zizmor" --no-progress \.github\/workflows/);
    assert.ok(!/continue-on-error/.test(s), "the lint step must be able to fail");
  });
  test("one SHA per action across all workflows, with a `# vX.Y.Z` comment (no drift between ci.yml and gitleaks.yml)", () => {
    const seen = new Map();
    for (const f of workflows) for (const m of code(wf[f]).join("\n").matchAll(/uses: ([\w.-]+\/[\w.-]+)@(\S+)(?: #\s*(\S+))?/g)) {
      assert.match(m[2], /^[0-9a-f]{40}$/, `${f}: ${m[1]} is not SHA-pinned`);
      assert.match(m[3] ?? "", /^v\d+\.\d+\.\d+$/, `${f}: ${m[1]} has no # vX.Y.Z comment`);
      const prev = seen.get(m[1]);
      assert.ok(!prev || (prev.sha === m[2] && prev.tag === m[3]), `${m[1]}: two different pins (${prev?.sha} vs ${m[2]})`);
      seen.set(m[1], { sha: m[2], tag: m[3] });
    }
    for (const a of ["actions/checkout", "actions/setup-node", "actions/upload-artifact"]) assert.ok(seen.has(a), a);
    assert.ok(!seen.has("actions/download-artifact"), "download-artifact is gone with the build job");
  });
});
describe("post-deploy-smoke.yml: production only, never a PR check", () => {
  const sm = wf["post-deploy-smoke.yml"];
  const c = code(sm).join("\n");
  test("triggers: push to main, daily schedule, manual; NO pull_request / pull_request_target", () => {
    assert.match(c, /^on:\n  push:\n    branches: \[main\]\n  schedule:\n    - cron: '[^']+'\n  workflow_dispatch: \{\}\n/m);
    assert.ok(!/pull_request/.test(c.split("\n").filter((l) => !/^\s+runs-on:/.test(l)).join("\n")), "a smoke of production must never run on a PR");
  });
  test("read-only permissions, no secrets, no npm, no PR-controlled expression in run:", () => {
    assert.match(c, /^permissions:\n  contents: read\n  checks: read( +#.*)?\n/m);
    assert.ok(!/write/.test(c.replace(/#.*$/gm, "")), "no write permission");
    assert.deepEqual([...c.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]), ["SMOKE_BYPASS_TOKEN"], "the only secret is the optional WAF bypass token");
    assert.match(c, /SMOKE_BYPASS_TOKEN: \$\{\{ secrets\.SMOKE_BYPASS_TOKEN \}\}/);
    assert.ok(!/npm |setup-node/.test(c), "curl only");
    assert.match(c, /timeout-minutes: 20/);
  });
  test("the smoke job runs only on refs/heads/main (SMOKE_BYPASS_TOKEN never reaches another ref)", () => {
    assert.match(sm, /^  smoke:\n(?:    .*\n)*?    if: github\.ref == 'refs\/heads\/main'$/m);
  });
  test("it is not a required check: `CI Gate` does not need it and ci.yml does not mention it", () => assert.ok(!/post-deploy-smoke|smoke\.sh/.test(ci)));
  test("smoke.sh: generic User-Agent, no secrets, the documented checks", () => {
    const s = read("scripts/ci/smoke.sh");
    assert.match(s, /UA="site-smoke-check\/1\.0"/);
    for (const n of ['"$ORIGIN/"', '"$ORIGIN/privacy"', "/book/smoke-", "www.$APEX_HOST", "frame-ancestors 'none'", "strict-transport-security", "x-content-type-options: nosniff"]) assert.ok(s.includes(n), n);
    assert.match(s, /^API="https:\/\/api\.beautica\.app"$/m, "the API address is a constant, not a variable");
    assert.match(s, /^MEDIA="https:\/\/media\.beautica\.app"$/m);
    assert.ok(!/TOKEN|SECRET|Authorization/i.test(s.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n").replace(/SMOKE_BYPASS_TOKEN/g, "").replace(/Access-Control-Request-Headers: authorization,content-type|for h in authorization content-type/g, "")), "no secret other than the optional SMOKE_BYPASS_TOKEN");
  });
  // Phase 106 D8: the job has only the files of the sparse checkout. smoke.sh and what it loads name every file as "$ROOT/<path>".
  const checkedOut = (text) => (/^          sparse-checkout: \|\n((?:            .+\n)+)/m.exec(text)?.[1] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const needed = () => {
    const files = new Set(["scripts/ci/smoke.sh"]);
    for (const f of files) for (const m of read(f).replace(/^\s*#.*$/gm, "").matchAll(/\$ROOT\/([\w./-]+)/g)) files.add(m[1].replace(/\.$/, ""));
    return [...files].sort();
  };
  test("the sparse checkout holds every file smoke.sh loads or reads, assetlinks.json among them (falsified)", () => {
    assert.deepEqual(needed(), ["public/.well-known/assetlinks.json", "scripts/ci/smoke-page.sh", "scripts/ci/smoke.sh"]);
    const missing = (text) => needed().filter((f) => !checkedOut(text).includes(f));
    assert.deepEqual(missing(sm), []);
    for (const f of needed()) assert.deepEqual(missing(sm.replace(`            ${f}\n`, "")), [f], "dropping it is detected");
    assert.match(sm, /^          sparse-checkout-cone-mode: false$/m);
    assert.doesNotMatch(read("scripts/ci/smoke.sh"), /^\s*(?:\.|source)\s+(?!"\$ROOT\/)/m, "nothing is loaded by another path");
  });
  test("the workflow hands over no other API address: fixed origin argument, and only the three known variables", () => {
    assert.match(c, /^        run: \.\/scripts\/ci\/smoke\.sh https:\/\/beautica\.app$/m);
    assert.deepEqual([...new Set([...c.matchAll(/^\s+(SMOKE_\w+):/gm)].map((m) => m[1]))].sort(), ["SMOKE_ATTEMPTS", "SMOKE_BYPASS_TOKEN", "SMOKE_DELAY"]);
    assert.doesNotMatch(c, /api\.beautica\.app|SMOKE_DEADLINE|SITE_KEY/);
  });
});

describe("TC-9 the quality budget of the full suite is unchanged (Q2/Q7)", () => {
  test("Lighthouse configs byte-identical (sha256) with 3 runs and the median", () => {
    // Re-pinned on purpose: lighthouserc.json now audits /dlia-maistriv with the home page budget (phase 059 page).
    // Re-pinned on purpose (phase 064): /porady + 2 guide URLs audited, guides join the legal-page block, a ₴ font-allowance block (6 files / 155 KB) for the 5 per-service guides; runs 3 and median unchanged, no existing budget loosened.
    // Re-pinned on purpose (phase 069 D13): /dlia-maistriv gets its own block with LCP 2100 ms, TEMPORARY until phase 072 restores 2000; / keeps 2000, nothing else changed.
    // Re-pinned on purpose (phase 070 D1): /dlia-kliientiv audited with its own block, LCP 2200 ms, TEMPORARY until phase 073; the index block is now /index only, nothing else changed.
    // Re-pinned on purpose (phase 073): the three TEMPORARY LCP entries (/, /dlia-maistriv, /dlia-kliientiv) are one shared (index|dlia-kliientiv|dlia-maistriv) entry at LCP 2000, other budgets identical. The lighthouse job also prints per-URL medians and uploads the reports (step pin). Re-pinned again (073 audit fix): only the _comment wording changed, no TEMPORARY word, no budget touched.
    // Re-pinned on purpose: only the image-LCP _comment wording changed (outdated LCP figure), no value, budget or assertion touched.
    // Re-pinned on purpose (phase 100): SEO minScore 0.63 on /l/cancel and /l/cancel-confirmed only (no image left, so image-alt drops out of the weights); nothing else changed.
    assert.equal(sha(read("lighthouserc.json")), "5439bb9d4a533a200de8861fbeb9f6f6757933c47c08a6e063079b2d869f1a49");
    assert.equal(sha(read("scripts/lighthouserc-admin.json")), "34c025bc1af58476a19f13988d308b87e8681a1b088850446584fd4034de7c62");
    for (const f of ["lighthouserc.json", "scripts/lighthouserc-admin.json"]) {
      const c = JSON.parse(read(f)).ci;
      assert.equal(c.collect.numberOfRuns, 3, f);
    }
  });
  test("lighthouse-ssr.mjs: RUNS default 3, PERF_MIN 90, BUDGET lcp 2400 / tbt 50 / cls 0.02 / js 20480", () => {
    const s = read("scripts/lighthouse-ssr.mjs");
    assert.match(s, /^const RUNS = Number\(arg\("--runs", 3\)\);$/m);
    assert.match(s, /^const PERF_MIN = Number\(process\.env\.PERF_MIN \?\? 90\);/m);
    assert.match(s, /^const BUDGET = \{ lcp: Number\(process\.env\.LCP_BUDGET \?\? 2400\), tbt: 50, cls: 0\.02, js: 20480 \};$/m);
  });
  test("the CI Lighthouse steps pass --runs 3 and the lhci step runs the shard config (assertMatrix untouched: the subset script only filters collect.url)", () => {
    assert.equal([...ci.matchAll(/node scripts\/lighthouse-ssr\.mjs --runs 3$/gm)].length, 2);
    assert.match(ci, /run: npx --no-install lhci autorun --config=\.\/\.lhci-shard\.json$/m);
    assert.match(ci, /node scripts\/check-admin\.mjs --group sample/);
    assert.match(ci, /node scripts\/check-admin\.mjs --group large/);
  });
  // The step list of each heavy job (comments, blanks and the W4 worker count stripped): editing, removing or reordering a step changes the hash.
  const stepText = (id) => {
    const body = new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, "m").exec(ci)[1];
    return body.split(/^    steps:\n/m)[1].split("\n").filter((l) => l.trim() && !/^\s*#/.test(l) && !/TEST_CONCURRENCY/.test(l)).join("\n");
  };
  // Pinned from the pre-phase-055 ci.yml (identical hashes before and after the phase: no step was added, removed, reordered or edited).
  const PINNED = {
    // e2e re-pinned on purpose: both CLS probe steps now include /dlia-maistriv (phase 059 page).
    // e2e re-pinned on purpose (audit cycle 1): the Lighthouse-profile CLS probe moved from the pool-1 leg to pool-2 (balances the legs); the stress probe stays on pool-1.
    // Re-pinned on purpose (CI pass 2): the three heavy jobs became matrices (legs selected by `if: matrix.shard == ...`), selection `if:`s on every step, per-leg `npm ci` + `npm run build`
    // (the build-once artifact is gone), lhci runs a shard config. Every original step still exists by name and command (test below); no budget, run count or spec was dropped.
    // Re-pinned on purpose (audit cycle 3): TEST_EXCLUDE gained ios-links,gen-aasa; those two static specs now run once in test:static, not per e2e leg.
    // Re-pinned on purpose (W084): TEST_EXCLUDE gained claims-needle-guard, a new contract-only spec excluded from the e2e pool (it runs in test:contract).
    e2e: "a726534c5b5c88ea5a40b0d64f6b9553b75640cf6adc2f08679e305519cb43cc",
    e2e_booking: "d0287ac9604aba22ec5616f44b7b511f8e4d36bad0241b9374e437b4c240a0f1",
    // lighthouse re-pinned on purpose: the report upload gained include-hidden-files (.lighthouseci is hidden, so nothing was uploaded).
    lighthouse: "9a1a103b6530dfe6020fddbe37aef0539dd1beef4175cb26ae6e650ea1df5092",
  };
  for (const id of Object.keys(PINNED))
    test(`${id}: step list pinned (change it on purpose: update the pin in the same PR and say why)`, () => assert.equal(sha(stepText(id)), PINNED[id], `current ${id} step hash: ${sha(stepText(id))}`));
  // Job-level knobs are outside the step hash: pin them too (a shortened timeout or a dropped CHROMIUM_PATH would silently weaken the heavy jobs).
  const jobHead = (id) => (new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, "m").exec(ci)?.[1] ?? "").split(/^    steps:/m)[0].split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const JOB_KNOBS = { e2e: { timeout: 10, chromium: true }, e2e_booking: { timeout: 10, chromium: true }, lighthouse: { timeout: 10, chromium: false } };
  const knobOffences = (head, id) => {
    const k = JOB_KNOBS[id];
    const out = [];
    if (!new RegExp(`^    timeout-minutes: ${k.timeout}$`, "m").test(head)) out.push(`${id}: timeout-minutes must be ${k.timeout}`);
    const env = /^    env:\n((?:      .*\n?)*)/m.exec(head)?.[1];
    if (k.chromium) { if (env?.trim() !== "CHROMIUM_PATH: /usr/bin/google-chrome") out.push(`${id}: job env must be exactly CHROMIUM_PATH: /usr/bin/google-chrome`); }
    else if (env !== undefined) out.push(`${id}: no job-level env expected`);
    return out;
  };
  for (const id of Object.keys(JOB_KNOBS)) test(`${id}: job timeout-minutes ${JOB_KNOBS[id].timeout} and env pinned`, () => assert.deepEqual(knobOffences(jobHead(id), id), []));
  test("falsified: a shorter timeout, a dropped or changed CHROMIUM_PATH, an extra env are flagged", () => {
    const h = jobHead("e2e");
    assert.ok(knobOffences(h.replace("timeout-minutes: 10", "timeout-minutes: 5"), "e2e").length > 0);
    assert.ok(knobOffences(h.replace("CHROMIUM_PATH: /usr/bin/google-chrome", "CHROMIUM_PATH: /usr/bin/chromium"), "e2e").length > 0);
    assert.ok(knobOffences(h.replace(/    env:\n.*\n/, ""), "e2e").length > 0);
    assert.ok(knobOffences(jobHead("lighthouse") + "    env:\n      X: 1\n", "lighthouse").length > 0);
  });
  test("falsified: removing or editing a step changes the pinned hash", () => {
    const t = stepText("e2e");
    assert.notEqual(sha(t.replace("node scripts/measure-cls.mjs --profiles stress", "node scripts/measure-cls.mjs --profiles x")), sha(t));
    assert.notEqual(sha(t.split("\n").slice(0, -3).join("\n")), sha(t));
  });
});

describe("TC-10 every tests/*.test.mjs runs in some job (Q7)", () => {
  const specs = readdirSync(join(ROOT, "tests")).filter((f) => f.endsWith(".test.mjs"));
  // Real, uncommented lines only: a spec named in a comment is not run by any step.
  const ciCode = code(ci).join("\n");
  const excluded = (/TEST_EXCLUDE:\s*([\w.,-]+)/.exec(ciCode)?.[1] ?? "").split(",").filter(Boolean);
  const staticScripts = `${pkg.scripts["test:static"]} ${pkg.scripts["test:contract"]}`;
  /** Where a spec runs: `npm test` (every file not excluded), a named `run-tests.mjs` step, or a package.json script a CI step runs. */
  const runners = (f, { excl = excluded, ciText = ciCode, scripts = staticScripts } = {}) => {
    ciText = code(ciText).join("\n");
    const r = [];
    if (!excl.some((x) => f.includes(x))) r.push("npm test");
    if (ciText.includes(`node scripts/run-tests.mjs tests/${f}`)) r.push("named step");
    if (scripts.includes(`tests/${f}`)) r.push("npm run test:static|contract");
    return r;
  };
  test("found the spec files (a broken glob would pass vacuously)", () => assert.ok(specs.length >= 73, `only ${specs.length} specs`));
  for (const f of specs) test(`${f} is executed by a CI job`, () => assert.ok(runners(f).length >= 1, `${f}: excluded from npm test and no step names it`));
  test("every TEST_EXCLUDE entry has a named step (an excluded spec never silently vanishes)", () => {
    for (const x of excluded) {
      const hit = specs.filter((f) => f.includes(x));
      assert.ok(hit.length >= 1, `TEST_EXCLUDE ${x} matches no spec`);
      for (const f of hit) assert.ok(runners(f, { excl: [] }).length >= 2 && runners(f).length >= 1, `${f} is excluded and has no step`);
    }
  });
  test("the three CI-meta specs run in the site job's `npm run test:static`", () => {
    for (const f of ["ci-changes.test.mjs", "ci-gate.test.mjs", "ci-workflows.test.mjs"]) assert.ok(pkg.scripts["test:static"].includes(`tests/${f}`), f);
  });
  test("falsified: a spec named only in a comment (or only in a commented TEST_EXCLUDE) is not counted as run", () => {
    assert.deepEqual(runners("zz-new.test.mjs", { excl: ["zz-new"], ciText: "      # node scripts/run-tests.mjs tests/zz-new.test.mjs\n" }), []);
    assert.deepEqual(runners("zz-new.test.mjs", { excl: ["zz-new"], ciText: "        run: node scripts/run-tests.mjs tests/zz-new.test.mjs\n" }), ["named step"]);
    assert.equal(/TEST_EXCLUDE:\s*([\w.,-]+)/.exec(code("          # TEST_EXCLUDE: a,b\n          TEST_EXCLUDE: c\n").join("\n"))[1], "c");
  });
  test("falsified: a new spec that is excluded and never named is reported uncovered", () => {
    assert.deepEqual(runners("zz-new.test.mjs", { excl: ["zz-new"] }), []);
    assert.deepEqual(runners("zz-new.test.mjs"), ["npm test"]);
  });
});

describe("measure-cls.mjs: the strict stress probe is scoped to the pages the redesign changed", () => {
  const src = read("scripts/measure-cls.mjs");
  const strictOf = (t) => /const STRICT_ROUTES = \[("\/"), ("\/dlia-maistriv")\];[\s\S]*strict: \{ widths: \[\[320, 700\], \[360, 700\], \[390, 800\], \[768, 1000\], \[1024, 800\], \[1280, 800\]\], delay: 600, limit: 0\.005 \},\s*base: \{ widths: \[\[320, 700\], \[360, 700\]\], delay: 400, limit: 0\.02 \}/.test(t);
  test("/ and /dlia-maistriv: 320-1280 px, 600 ms, 0.005; every other route: origin/dev's 320/360 px, 400 ms, 0.02", () => {
    assert.ok(strictOf(src));
  });
  test("falsified: widening STRICT_ROUTES, a looser strict limit, or a changed base probe is flagged", () => {
    assert.ok(!strictOf(src.replace('"/dlia-maistriv"]', '"/dlia-maistriv", "/terms"]')));
    assert.ok(!strictOf(src.replace("delay: 600, limit: 0.005", "delay: 600, limit: 0.02")));
    assert.ok(!strictOf(src.replace("delay: 400, limit: 0.02", "delay: 600, limit: 0.005")));
    assert.ok(!strictOf(src.replace("[1280, 800]", "[1024, 800]")));
  });
});

describe("CI pass 2: sharding + impact selection wiring", () => {
  const job = (id) => new RegExp(`^  ${id}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n|(?![\\s\\S]))`, "m").exec(ci)?.[1] ?? "";
  const legs = (id) => /^        shard: \[([\w, -]+)\]$/m.exec(job(id))?.[1].split(/,\s*/) ?? [];
  const stepsOf = (id) => (job(id).split(/^    steps:\n/m)[1] ?? "").split(/^      - /m).slice(1).map((t) => t.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n"));
  const ifOf = (st) => /^        if: (.*)$/m.exec(st)?.[1] ?? "";
  test("matrix legs: responsive a|b, e2e pool-1|pool-2|flow, e2e_booking a|b, lighthouse lh-1..3 + admin-sample|admin-large", () => {
    assert.deepEqual(legs("responsive"), ["a", "b"]);
    assert.deepEqual(legs("e2e"), ["pool-1", "pool-2", "flow"]);
    assert.deepEqual(legs("e2e_booking"), ["a", "b"]);
    assert.deepEqual(legs("lighthouse"), ["lh-1", "lh-2", "lh-3", "admin-sample", "admin-large"]);
  });
  test("the number of lighthouse shard legs equals `--of N`; the number of e2e pool legs equals the n of TEST_SHARD i/n", () => {
    const of = Number(/lhci-subset\.mjs --shard "\$\{SHARD#lh-\}" --of (\d+)/.exec(ci)?.[1]);
    assert.equal(legs("lighthouse").filter((l) => l.startsWith("lh-")).length, of);
    const n = Number(/TEST_SHARD: \$\{\{ matrix\.shard == 'pool-1' && '1\/(\d+)' \|\| '2\/(\d+)' \}\}/.exec(ci)?.[1]);
    assert.equal(legs("e2e").filter((l) => l.startsWith("pool-")).length, n);
    assert.ok(/'2\/(\d+)'/.exec(ci)[1] === String(n));
  });
  test("e2e: the booking-flow steps run only on the `flow` leg and only when e2e_scope != 'pages'; the setup of that leg is skipped with them; the pool step gets TEST_SKIP from e2e_exclude", () => {
    const st = stepsOf("e2e");
    const flowSteps = st.filter((t) => /run-tests\.mjs tests\/(booking-flow|booking-flow-b|book-compact|service-copy-hint|book-blocked|booking-privacy|book-reminders)\.test\.mjs/.test(t));
    assert.equal(flowSteps.length, 7);
    for (const t of flowSteps) assert.equal(ifOf(t), "matrix.shard == 'flow' && needs.changes.outputs.e2e_scope != 'pages'", t.split("\n")[0]);
    for (const t of st.slice(0, 4)) assert.equal(ifOf(t), "matrix.shard != 'flow' || needs.changes.outputs.e2e_scope != 'pages'", t.split("\n")[0]);
    const pool = st.find((t) => /run: npm test\n/.test(t));
    assert.match(pool, /TEST_SKIP: \$\{\{ needs\.changes\.outputs\.e2e_exclude \}\}/);
    assert.equal(ifOf(pool), "matrix.shard != 'flow'");
    const cls = st.filter((x) => /measure-cls/.test(x));
    assert.equal(cls.length, 2);
    for (const t of cls) assert.equal(ifOf(t), /--profiles lighthouse/.test(t) ? "matrix.shard == 'pool-2'" : "matrix.shard == 'pool-1'", "Lighthouse-profile CLS probe on pool-2, stress probe on pool-1");
  });
  test("lighthouse: the first step (plain node, before setup-node) selects the shard; every later step is skipped on an empty shard; reports are uploaded per shard", () => {
    const st = stepsOf("lighthouse");
    assert.match(st[0], /actions\/checkout/);
    assert.match(st[1], /id: subset/);
    assert.match(st[1], /lhci-subset\.mjs --shard "\$\{SHARD#lh-\}" --of 3 --urls "\$\{LH_URLS:-all\}"/);
    assert.match(st[1], /LH_URLS: \$\{\{ needs\.changes\.outputs\.lh_urls \}\}/);
    assert.match(st[1], /LH_ADMIN: \$\{\{ needs\.changes\.outputs\.lh_admin \}\}/);
    assert.ok(st.findIndex((t) => /actions\/setup-node/.test(t)) > 1, "setup-node comes after the selection step");
    for (const t of st.slice(2)) assert.match(ifOf(t), /steps\.subset\.outputs\.empty != 'true'/, t.split("\n")[0]);
    assert.match(st.find((t) => /lhci-medians/.test(t)), /if: always\(\) && startsWith\(matrix\.shard, 'lh-'\) && steps\.subset\.outputs\.empty != 'true'/);
    assert.match(st.find((t) => /upload-artifact/.test(t)), /name: lighthouse-reports-\$\{\{ matrix\.shard \}\}/);
    assert.match(st.find((t) => /--group sample/.test(t)), /matrix\.shard == 'admin-sample'/);
    assert.match(st.find((t) => /--group large/.test(t)), /matrix\.shard == 'admin-large'/);
  });
  test("e2e_booking: every spec step belongs to exactly one leg; the five Lighthouse pages and four spec runs are all still there", () => {
    const st = stepsOf("e2e_booking").filter((t) => /run-tests|lighthouse-ssr/.test(t));
    assert.equal(st.length, 6);
    for (const t of st) assert.match(ifOf(t), /^matrix\.shard == '[ab]'$/);
    const where = (re) => ifOf(st.find((t) => re.test(t)));
    assert.equal(where(/book-salon-wizard/), "matrix.shard == 'a'");
    assert.equal(where(/review-page/), "matrix.shard == 'a'");
    assert.equal(where(/AXE_WIDTHS: "360"/), "matrix.shard == 'a'");
    assert.equal(where(/AXE_WIDTHS: "768,1280"/), "matrix.shard == 'b'");
    assert.equal(where(/rail-8888/), "matrix.shard == 'a'");
    assert.equal(where(/oksana-ab12","\/book\/s\/lavanda/), "matrix.shard == 'b'");
  });
  test("responsive: the two halves together are exactly the route list of the old single step", () => {
    const routes = [...ci.matchAll(/check-responsive\.mjs --routes (\S+)/g)].flatMap((m) => m[1].split(","));
    assert.deepEqual(routes, "/,/dlia-kliientiv,/dlia-maistriv,/porady,/porady/yak-obraty-maistra-manikiuru,/404,/privacy,/terms,/support,/delete-account,/l/invite,/l/booking,/l/review,/l/cancel,/l/cancel-confirmed".split(","));
    assert.equal(new Set(routes).size, routes.length, "no route twice");
  });
  test("every original step still exists by name (nothing dropped when the jobs were split)", () => {
    const names = ["Tests (flows, /api/delete-request contract, headers + SEO, link-page SSR; without the slow booking specs)", "Tests - guest booking flow, part 1 (browser, mock backend)", "Tests - guest booking flow, part 2 (browser, mock backend)", "Tests - compact confirm + done screens (browser, mock backend)", "Tests - service copy hint (browser, mock backend)", "Tests - blocked-phone banner (browser, mock backend)", "Tests - guest booking privacy (data flow + analytics funnel)", "Tests - booking success screen reminders + done-step CLS", "CLS probe - Lighthouse-like profile", "CLS probe - late-font stress profile", "Tests - salon booking wizard (browser, mock backend)", "Tests - guest review page (browser, mock backend)", "Tests - axe sweep of the link pages (360 px)", "Tests - axe sweep of the link pages (768 and 1280 px)", "Lighthouse - SSR link pages (master, salon, review form)", "Lighthouse - SSR link pages (photo rail, sorted view)", "Lighthouse medians per URL (LCP, CLS, TBT, perf)", "Upload Lighthouse reports", "/admin quality gate (harness, sample data)", "/admin quality gate (harness, large variants)"];
    for (const n of names) assert.ok(ci.includes(`- name: ${n}\n`), n);
  });
  test("the `site` job no longer runs the responsive check (its own job) and still runs everything else", () => assert.ok(!/check-responsive/.test(job("site"))));
  test("lhci-medians and the per-shard report artifact: one artifact name per leg (no upload-artifact name collision)", () => {
    const up = stepsOf("lighthouse").filter((t) => /upload-artifact/.test(t));
    assert.equal(up.length, 1);
    assert.match(up[0], /name: lighthouse-reports-\$\{\{ matrix\.shard \}\}/);
  });
});
