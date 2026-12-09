// Prints the per-URL median of the lhci runs (.lighthouseci/lhr-*.json) in the job log: LCP, CLS, TBT and the performance score.
// lhci itself only prints the failed assertions, so a green run hid how close each page sat to its budget (phase 073).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? ".lighthouseci";
const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^lhr-.*\.json$/.test(f)) : [];
if (files.length === 0) {
  console.log("no lhci reports");
  process.exit(0);
}
const byUrl = new Map();
let used = 0;
for (const f of files) {
  try {
    const lhr = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const url = new URL(lhr.finalDisplayedUrl ?? lhr.finalUrl).pathname;
    const a = lhr.audits;
    const row = byUrl.get(url) ?? [];
    row.push({ lcp: a["largest-contentful-paint"].numericValue, cls: a["cumulative-layout-shift"].numericValue, tbt: a["total-blocking-time"].numericValue, perf: lhr.categories.performance.score * 100 });
    byUrl.set(url, row);
    used++;
  } catch (e) {
    console.log(`skipped ${f}: ${e.message}`);
  }
}
const median = (xs) => {
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
console.log(`lhci medians over ${used} runs (${byUrl.size} urls)`);
console.log("url".padEnd(52), "runs", "LCP ms".padStart(8), "CLS".padStart(7), "TBT ms".padStart(7), "perf".padStart(5));
for (const [url, rows] of [...byUrl].sort(([x], [y]) => x.localeCompare(y))) {
  const col = (k) => median(rows.map((r) => r[k]));
  console.log(url.padEnd(52), String(rows.length).padStart(4), col("lcp").toFixed(0).padStart(8), col("cls").toFixed(4).padStart(7), col("tbt").toFixed(0).padStart(7), col("perf").toFixed(0).padStart(5), ` lcp runs: ${rows.map((r) => r.lcp.toFixed(0)).join(" / ")}`);
}
