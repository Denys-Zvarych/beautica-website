#!/usr/bin/env node
// Phase 055: the `CI Gate` job (the one required check, OD-1). Summarises the jobs it `needs` and decides merge-readiness.
// Run from the BASE branch copy of this file (the head copy only while the base has none: the PR that introduces it).
//
// Env: NEEDS_JSON (toJSON(needs)), PR_NUMBER, GITHUB_REPOSITORY, GH_TOKEN (read the live draft flag via `gh`), GITHUB_STEP_SUMMARY.
//
// Passes only when:
//   * `changes` and `site` succeeded (always required) and nothing failed or was cancelled;
//   * `responsive` and `lint` succeeded, or were skipped while `changes` says so explicitly (dist_relevant == "false" / lint_relevant == "false"); a skip with
//     any other or a missing value fails (fail closed);
//   * every heavy job (e2e, e2e_booking, lighthouse) that is NEEDED succeeded. A job is needed when `changes` output run_<job> is "true", or missing (an old
//     base classifier, the bootstrap PR) while heavy != "false", or ANY other value (fail open). A needed job that was skipped = fail. A job that is not
//     needed (run_<job> == "false", or missing with heavy == "false") may be success or skipped. A matrix job reports ONE aggregate result: a failed leg is
//     `failure`, a cancelled one `cancelled`; a leg that exits early (empty Lighthouse shard) is a success, so the gate stays fail-closed;
//   * if any job is not needed, the reason is `allowlist`, `selective` or `draft`. promotion / full-ci / classifier-error / empty-diff / unknown-base must
//     have run_* all "true", e2e_scope all, lh_urls all, lh_admin true (a full run is never narrowed).
// A `draft` deferral ALWAYS fails: `DEFERRED: draft`, or `STALE DEFERRED` when the live PR is not a draft (or the API cannot say): fail closed.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Heavy job -> the `changes` output that says whether it is needed. */
export const HEAVY_OUTPUT = Object.freeze({ e2e: "run_e2e", e2e_booking: "run_e2e_booking", lighthouse: "run_lighthouse" });
export const HEAVY = Object.freeze(Object.keys(HEAVY_OUTPUT));
export const REQUIRED = Object.freeze(["changes", "site", "responsive", "lint", ...HEAVY]);
/** Always-run-unless-provably-irrelevant jobs -> [changes output, the only value that lets the job be skipped]. A missing output = not provable = must succeed. */
export const SKIPPABLE = Object.freeze({ responsive: ["dist_relevant", "false"], lint: ["lint_relevant", "false"] });
/** Reasons that mean "run everything": the outputs must say so too. */
export const FULL_REASONS = Object.freeze(["promotion", "full-ci", "classifier-error", "empty-diff", "unknown-base"]);
const SKIP_REASONS = Object.freeze(["draft", "allowlist", "selective"]);

/**
 * @param {{ needs: Record<string, { result?: string, outputs?: Record<string, string> }>, getLiveDraft: () => string }} i
 *   getLiveDraft returns "true" | "false" | other text, or throws; it is only called for a draft deferral.
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function evaluate({ needs, getLiveDraft }) {
  const errors = [];
  const n = needs && typeof needs === "object" ? needs : {};
  const result = (j) => (typeof n[j]?.result === "string" ? n[j].result : "missing");
  const out = n.changes?.outputs && typeof n.changes.outputs === "object" ? n.changes.outputs : {};

  for (const j of REQUIRED) {
    const r = result(j);
    if (r === "failure" || r === "cancelled") errors.push(`${j}: ${r}`);
    else if (r === "missing") errors.push(`${j}: result missing`);
    else if (r !== "success" && r !== "skipped") errors.push(`${j}: unexpected result '${r}'`);
  }
  for (const j of ["changes", "site"]) if (result(j) !== "success") errors.push(j === "changes" ? "changes must succeed (it decides what runs)" : `${j} must succeed (always required), got '${result(j)}'`);
  for (const [j, [key, value]] of Object.entries(SKIPPABLE)) {
    const r = result(j);
    if (r === "success") continue;
    if (r === "skipped" && out[key] === value) continue; // provably irrelevant: the classifier said so explicitly
    errors.push(`${j} must succeed (skipped only when ${key}='${value}'), got '${r}' with ${key}='${out[key] ?? ""}'`);
  }

  const heavy = out.heavy !== "false"; // empty, missing or anything but the literal "false" = run everything
  const reason = out.reason ?? "";
  const needed = (j) => {
    const v = out[HEAVY_OUTPUT[j]];
    if (v === "false") return false;
    if (v === undefined || v === "") return heavy; // an old base classifier wrote no run_*: the heavy flag decides
    return true; // "true" or any other value: fail open
  };
  const skipped = [];
  for (const j of HEAVY) {
    if (needed(j)) {
      if (result(j) !== "success") errors.push(`${j} is needed (${HEAVY_OUTPUT[j]}='${out[HEAVY_OUTPUT[j]] ?? ""}', heavy='${out.heavy ?? ""}') but is '${result(j)}': required work did not pass`);
    } else skipped.push(j);
  }
  if (FULL_REASONS.includes(reason)) {
    const full = HEAVY.every((j) => out[HEAVY_OUTPUT[j]] === "true") && out.e2e_scope === "all" && out.lh_urls === "all" && out.lh_admin === "true";
    if (!full) errors.push(`reason '${reason}' means a full run, but the outputs narrow it (run_*, e2e_scope, lh_urls, lh_admin must be true/all)`);
  }
  if (skipped.length > 0) {
    if (reason === "draft") {
      let live = "";
      try {
        live = String(getLiveDraft()).trim();
      } catch (e) {
        errors.push(`STALE DEFERRED: the live draft check failed (${String(e.message).split("\n")[0]}); failing closed`);
      }
      if (live === "true") errors.push("DEFERRED: draft");
      else if (!errors.some((x) => x.startsWith("STALE DEFERRED"))) errors.push(`STALE DEFERRED: the PR is no longer a draft (live draft='${live}'); re-run CI on the ready head`);
    } else if (!SKIP_REASONS.includes(reason)) {
      errors.push(`${skipped.join(", ")} not needed but the reason is unknown '${reason}' (heavy=${out.heavy ?? ""})`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function liveDraftViaGh() {
  const { PR_NUMBER = "", GITHUB_REPOSITORY = "" } = process.env;
  if (!/^\d+$/.test(PR_NUMBER) || !/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY)) throw new Error("PR number or repository invalid");
  return execFileSync("gh", ["api", `repos/${GITHUB_REPOSITORY}/pulls/${PR_NUMBER}`, "--jq", ".draft"], { encoding: "utf8", timeout: 30_000 });
}

function main() {
  let needs;
  try {
    needs = JSON.parse(process.env.NEEDS_JSON ?? "");
  } catch {
    console.error("::error::CI Gate: NEEDS_JSON missing or invalid");
    process.exit(1);
  }
  const { ok, errors } = evaluate({ needs, getLiveDraft: liveDraftViaGh });
  const lines = [`### CI Gate: ${ok ? "PASS" : "FAIL"}`, "", ...REQUIRED.map((j) => `- ${j}: ${needs[j]?.result ?? "missing"}`), `- heavy: ${needs.changes?.outputs?.heavy ?? ""} (${needs.changes?.outputs?.reason ?? ""}); e2e=${needs.changes?.outputs?.run_e2e ?? ""} (${needs.changes?.outputs?.e2e_scope ?? ""}) booking=${needs.changes?.outputs?.run_e2e_booking ?? ""} lighthouse=${needs.changes?.outputs?.run_lighthouse ?? ""} urls=${needs.changes?.outputs?.lh_urls ?? ""} admin=${needs.changes?.outputs?.lh_admin ?? ""}`, ...errors.map((e) => `- **${e}**`)];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  for (const e of errors) console.error(`::error::${e}`);
  console.log(lines.join("\n"));
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
