#!/usr/bin/env node
// Writes the lhci config of ONE Lighthouse shard: lighthouserc.json with `ci.collect.url` filtered, everything else (assertMatrix, runs, settings) untouched.
//
//   node scripts/ci/lhci-subset.mjs --shard 2 --of 3 --urls "all|none|/privacy.html /terms.html" [--config lighthouserc.json] [--out .lhci-shard.json]
//
// URL assignment: round-robin by POSITION over the FULL url list of the config (url i belongs to shard (i mod of) + 1), THEN intersected with --urls, so a URL always
// lands on the same shard whatever else changed. Prints and (when $GITHUB_OUTPUT is set) writes `empty=true|false`: an empty shard writes no config and the job skips
// every later step. Exit 1 on malformed input or a --urls path that is not in the config (a typo must never read as "nothing to measure").
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const pathOf = (u) => new URL(u).pathname;

/**
 * @param {{ ci: { collect: { url: string[] } } }} config  parsed lighthouserc.json
 * @param {{ shard: number, of: number, urls: string }} sel  urls = "all" | "none" | space-separated dist paths (e.g. "/privacy.html")
 * @returns {{ config: object | null, urls: string[], empty: boolean }}
 */
export function subset(config, { shard, of, urls }) {
  if (!Number.isInteger(of) || of < 1 || !Number.isInteger(shard) || shard < 1 || shard > of) throw new Error(`--shard ${shard} --of ${of}: need integers with 1 <= shard <= of`);
  const all = config?.ci?.collect?.url;
  if (!Array.isArray(all) || all.length === 0 || !all.every((u) => typeof u === "string")) throw new Error("config has no ci.collect.url list");
  if (typeof urls !== "string") throw new Error("--urls is missing");
  const sel = urls.trim();
  const wanted = sel === "all" ? null : sel === "none" ? [] : sel.split(/\s+/);
  const known = new Set(all.map(pathOf));
  for (const w of wanted ?? []) {
    if (!/^\/[\w./-]*$/.test(w)) throw new Error(`--urls entry '${w}' is not a dist path`);
    if (!known.has(w)) throw new Error(`--urls entry '${w}' is not in the lighthouse config`);
  }
  const mine = all.filter((u, i) => i % of === shard - 1 && (wanted === null || wanted.includes(pathOf(u))));
  if (mine.length === 0) return { config: null, urls: [], empty: true };
  return { config: { ...config, ci: { ...config.ci, collect: { ...config.ci.collect, url: mine } } }, urls: mine, empty: false };
}

function main() {
  const args = process.argv.slice(2);
  const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  try {
    const r = subset(JSON.parse(readFileSync(arg("--config", "lighthouserc.json"), "utf8")), { shard: Number(arg("--shard")), of: Number(arg("--of")), urls: arg("--urls") });
    if (r.config) writeFileSync(arg("--out", ".lhci-shard.json"), JSON.stringify(r.config, null, 2) + "\n");
    console.log(`lhci-subset: shard ${arg("--shard")}/${arg("--of")}: ${r.urls.length} url(s), empty=${r.empty}${r.urls.length ? "\n  " + r.urls.map(pathOf).join("\n  ") : ""}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `empty=${r.empty}\n`);
  } catch (e) {
    console.error(`lhci-subset: ${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
