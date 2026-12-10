#!/usr/bin/env node
// Phase 055 + CI pass 2: decides which of the heavy CI jobs (e2e, e2e_booking, lighthouse) a PR needs, and how much of each. Called by the `changes`
// job of .github/workflows/ci.yml (the whole scripts/ci/ directory is taken from the BASE branch when it has one). Writes to $GITHUB_OUTPUT:
//   heavy=true|false  reason=<why>  run_e2e  run_e2e_booking  run_lighthouse (true|false)  e2e_scope=all|pages  lh_urls=all|none|<dist paths>
//   lh_admin=true|false  e2e_exclude=<regex of spec files skipped when e2e_scope=pages>
//   dist_relevant=false only when EVERY file is dist-irrelevant (docs, *.md, LICENSE ...): the `responsive` job is then skipped; any doubt = true
//   lint_relevant=true when a .github/** or *.sh file changed (or on any doubt): the `lint` job runs, else it is skipped
// The per-file logic lives in impact.mjs.
//
// Deny by default: a job is skipped only when (a) the PR is a draft (the gate then FAILS `DEFERRED: draft`, see gate.mjs), (b) EVERY changed file is on the
// allow-list of files that cannot change dist/, or (c) the impact analysis proves the job unaffected. Anything else, and every error or doubt, runs everything.
//
// Order (first match wins): base main -> everything | classifier error -> everything | label full-ci -> everything | empty/invalid file list -> everything |
// draft -> nothing (reason draft) | every file allow-listed -> nothing (reason allowlist) | impact analysis (reason selective, or site-files when nothing narrowed).
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { ALLOW_DENY, ALLOW_EXACT, ALLOW_PREFIXES, analyze, fsContext, isAllowListed } from "./impact.mjs";

export { ALLOW_DENY, ALLOW_EXACT, ALLOW_PREFIXES, isAllowListed };

const none = { run_e2e: false, run_e2e_booking: false, run_lighthouse: false, e2e_scope: "all", lh_urls: "none", lh_admin: false, e2e_exclude: "" };
const everything = { run_e2e: true, run_e2e_booking: true, run_lighthouse: true, e2e_scope: "all", lh_urls: "all", lh_admin: true, e2e_exclude: "" };
const full = (reason) => ({ heavy: true, reason, ...everything, dist_relevant: true, lint_relevant: true });

/** dist_relevant=false only for paths that cannot change dist/ (the `responsive` job builds and checks it): any *.md outside src/public/tests, docs/**, LICENSE, CODEOWNERS, dependabot.yml, issue templates. */
export function isDistIrrelevant(path) {
  if (typeof path !== "string" || path === "" || /[\\\0\n\r]/.test(path) || path.startsWith("/")) return false;
  const parts = path.split("/");
  if (parts.some((s) => s === "" || s === "." || s === "..")) return false;
  if (path === "LICENSE" || path === ".github/CODEOWNERS" || path === ".github/dependabot.yml") return true;
  if (path.startsWith("docs/") || path.startsWith(".github/ISSUE_TEMPLATE/")) return true;
  return path.endsWith(".md") && !["src", "public", "tests"].includes(parts[0]); // a markdown file under src/ is page content (src/content/**.md)
}
/** lint_relevant=true when the workflow/shell lint has something to look at: anything under .github/ or any *.sh. */
export const isLintRelevant = (path) => typeof path === "string" && (path.startsWith(".github/") || path.endsWith(".sh"));

/**
 * @param {{ files?: Array<string | { path: string, status?: string }>, baseRef?: string, draft?: boolean, labels?: string[], error?: unknown, ctx?: object }} i
 *   ctx = file access for the impact analysis (impact.mjs fsContext); without one every src file is a doubt -> everything.
 * @returns {{ heavy: boolean, reason: string, run_e2e: boolean, run_e2e_booking: boolean, run_lighthouse: boolean, e2e_scope: string, lh_urls: string, lh_admin: boolean, e2e_exclude: string }}
 */
export function classify({ files, baseRef, draft = false, labels = [], error = null, ctx = null, onUnparsed = undefined } = {}) {
  if (baseRef === "main") return full("promotion"); // dev -> main always runs everything (draft, label and files irrelevant)
  if (error) return full("classifier-error");
  if (baseRef !== "dev") return full("unknown-base");
  if (Array.isArray(labels) && labels.includes("full-ci")) return full("full-ci");
  if (!Array.isArray(files) || files.length === 0) return full("empty-diff");
  const paths = files.map((f) => (typeof f === "string" ? f : f?.path));
  const flags = { dist_relevant: !paths.every(isDistIrrelevant), lint_relevant: paths.some(isLintRelevant) };
  if (draft === true) return { heavy: false, reason: "draft", ...none, ...flags };
  if (paths.every(isAllowListed)) return { heavy: false, reason: "allowlist", ...none, ...flags };
  let outputs;
  try {
    outputs = analyze({ files, onUnparsed, ctx: ctx ?? { read: () => null, list: () => [], readBase: () => null } }).outputs;
  } catch {
    return full("classifier-error");
  }
  const { narrowed, ...rest } = outputs;
  const heavy = rest.run_e2e || rest.run_e2e_booking || rest.run_lighthouse;
  return { heavy, reason: narrowed ? "selective" : "site-files", ...rest, ...flags };
}

// Workflow-command escaping (the runner's own rules): a path is attacker-chosen (`git diff -z` allows newlines), so it must never reach a log line raw.
const escData = (v) => String(v).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escProp = (v) => escData(v).replace(/:/g, "%3A").replace(/,/g, "%2C");
/** The visible form of a fail-closed fallback: one annotation line per file the impact graph cannot parse. */
export const unparsedWarning = (path, reason) => `::warning file=${escProp(path)}::impact graph cannot parse ${escData(path)} (${escData(reason)}); all src changes run the full suite`;
/** Step-summary form: one markdown bullet, the path as inline code with newlines and backticks neutralised (never a line of its own, never starting with `::`). */
export const unparsedSummary = (path, reason) => `- impact graph cannot parse \`${JSON.stringify(String(path)).slice(1, -1).replace(/`/g, "'")}\` (${escData(reason)}); all src changes run the full suite`;

function main() {
  const env = process.env;
  let result;
  const warnings = [];
  try {
    const sha = /^[0-9a-f]{40}$/;
    if (!sha.test(env.BASE_SHA ?? "") || !sha.test(env.HEAD_SHA ?? "")) throw new Error("BASE_SHA / HEAD_SHA missing or not a 40-char sha");
    // --no-renames: a rename lists BOTH paths (the old one as D), so moving src/x into docs/ is still a site-file change.
    const out = execFileSync("git", ["diff", "--name-status", "--no-renames", "-z", `${env.BASE_SHA}...${env.HEAD_SHA}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const tok = out.split("\0");
    const files = [];
    for (let i = 0; i + 1 < tok.length; i += 2) files.push({ status: tok[i].slice(0, 1), path: tok[i + 1] });
    const labels = env.LABELS_JSON ? JSON.parse(env.LABELS_JSON) : [];
    if (!Array.isArray(labels)) throw new Error("LABELS_JSON is not an array");
    const readBase = (p) => {
      try {
        return execFileSync("git", ["show", `${env.BASE_SHA}:${p}`], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        return null;
      }
    };
    result = classify({ files, baseRef: env.BASE_REF, draft: env.DRAFT === "true", labels, ctx: fsContext(process.cwd(), { readBase }), onUnparsed: (path, reason) => warnings.push([unparsedWarning(path, reason), unparsedSummary(path, reason)]) });
  } catch (e) {
    console.error(`classify-changes: ${e.message}: running everything`);
    result = full("classifier-error");
  }
  const lines = Object.entries(result).map(([k, v]) => `${k}=${v}`);
  console.log(`classify-changes:\n  ${lines.join("\n  ")}`);
  for (const [w] of warnings) console.log(w);
  if (warnings.length && env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, warnings.map(([, m]) => m).join("\n") + "\n");
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, lines.join("\n") + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
