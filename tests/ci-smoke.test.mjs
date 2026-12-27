// scripts/ci/smoke.sh (post-deploy smoke of the LIVE site) and .github/dependabot.yml: behaviour and shape. Pure Node + bash: a fake `curl` first on PATH
// answers every request, so nothing touches the network and no server or build is needed.
//   - smoke.sh: every documented check fails the run on its own, a passing site exits 0, retries re-run the whole list, every failure is annotated
//   - dependabot.yml: weekly, into `dev` (never main), 7/14-day cooldown, minor+patch grouped, both ecosystems
//   - source guard: smoke.sh and the pull_request_target guard never pipe into a quiet grep
// Falsification hooks (so a mutated COPY can be tested without touching the product files): CI_SMOKE_SCRIPT, CI_DEPENDABOT_FILE, CI_PRT_GUARD_SCRIPT.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";

const SMOKE = process.env.CI_SMOKE_SCRIPT ?? join(ROOT, "scripts/ci/smoke.sh");
const DEPENDABOT = process.env.CI_DEPENDABOT_FILE ?? join(ROOT, ".github/dependabot.yml");

// The fake curl: answers like a healthy beautica.app unless FAKE_* env says otherwise; logs every URL it was asked for.
//   FAKE_STATUS="/privacy=500,/book/smoke-*=502"   per-path (or prefix*) status override (apex host)       FAKE_WWW="302 https://beautica.app/privacy"   www answer
//   FAKE_DROP_HEADER=x-content-type-options   leave one header out                FAKE_CSP_NO_FRAME=1   CSP without frame-ancestors
//   FAKE_HOME_FAILS=N  `/` answers 503 for its first N requests (a deploy that is still propagating)
//   FAKE_CHALLENGE="/"   paths (comma list, exact) answered 403 WITH `cf-mitigated: challenge`  (a plain 403 = FAKE_STATUS "/=403", no header)
//   FAKE_HLOG   file: every `-H` header value of every request is appended to it (what the smoke sends)
const FAKE_CURL = `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
const url = a.find((x) => /^https?:\\/\\//.test(x));
const u = new URL(url);
const e = process.env;
fs.appendFileSync(e.FAKE_LOG, url + "\\n");
a.forEach((x, i) => { if (x === "-H") fs.appendFileSync(e.FAKE_HLOG, a[i + 1] + "\\n"); });
const challenged = (e.FAKE_CHALLENGE ?? "").split(",").filter(Boolean).includes(u.pathname) && !u.host.startsWith("www.");
const dTarget = a.includes("-D") ? a[a.indexOf("-D") + 1] : null;
if (dTarget === "-" && challenged) {
  process.stdout.write("HTTP/2 403\\r\\ncf-mitigated: challenge\\r\\n\\r\\n");
  process.exit(0);
}
if (dTarget === "-") {
  const csp = e.FAKE_CSP_NO_FRAME ? "default-src 'self'" : "default-src 'self'; frame-ancestors 'none'";
  const h = ["HTTP/2 200", "content-security-policy: " + csp, "strict-transport-security: max-age=63072000", "x-content-type-options: nosniff", "referrer-policy: strict-origin-when-cross-origin", "permissions-policy: camera=()"];
  process.stdout.write(h.filter((l) => !e.FAKE_DROP_HEADER || !l.toLowerCase().startsWith(e.FAKE_DROP_HEADER + ":")).join("\\r\\n") + "\\r\\n\\r\\n");
  process.exit(0);
}
if (u.host.startsWith("www.")) {
  process.stdout.write(e.FAKE_WWW ?? "301 https://" + u.host.slice(4) + u.pathname);
  process.exit(0);
}
const over = Object.fromEntries((e.FAKE_STATUS ?? "").split(",").filter(Boolean).map((p) => p.split("=")));
let code = u.pathname === "/" || u.pathname === "/privacy" || u.pathname === "/.well-known/assetlinks.json" ? "200" : "404";
if (u.pathname === "/") {
  const n = fs.existsSync(e.FAKE_HOME_COUNT) ? Number(fs.readFileSync(e.FAKE_HOME_COUNT, "utf8")) : 0;
  fs.writeFileSync(e.FAKE_HOME_COUNT, String(n + 1));
  if (n < Number(e.FAKE_HOME_FAILS ?? 0)) code = "503";
}
for (const [k, v] of Object.entries(over)) if (k === u.pathname || (k.endsWith("*") && u.pathname.startsWith(k.slice(0, -1)))) code = v;
if (challenged) code = "403";
if (dTarget && dTarget !== "-") fs.writeFileSync(dTarget, "HTTP/2 " + code + "\\r\\n" + (challenged ? "cf-mitigated: challenge\\r\\n" : "") + "\\r\\n");
process.stdout.write(code);
`;

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "ci-smoke-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/curl"), FAKE_CURL);
  chmodSync(join(dir, "bin/curl"), 0o755);
});
after(() => rmSync(dir, { recursive: true, force: true }));

let seq = 0;
const smoke = (env = {}, ...args) => {
  const id = ++seq;
  const log = join(dir, `log-${id}`);
  const count = join(dir, `count-${id}`);
  const hlog = join(dir, `hlog-${id}`);
  writeFileSync(log, "");
  writeFileSync(hlog, "");
  const r = spawnSync("bash", [SMOKE, ...args], { encoding: "utf8", timeout: 30_000, env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_LOG: log, FAKE_HLOG: hlog, FAKE_HOME_COUNT: count, SMOKE_DELAY: "0", ...env } });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}`, urls: readFileSync(log, "utf8").split("\n").filter(Boolean), headers: readFileSync(hlog, "utf8").split("\n").filter(Boolean) };
};

describe("smoke.sh: a healthy site", () => {
  test("every check passes -> exit 0, `smoke OK`, and it asked for exactly the documented URLs (the live apex, the www host, an unknown slug, an unknown path)", () => {
    const r = smoke();
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /smoke OK \(https:\/\/beautica\.app, attempt 1\/1\)/);
    const paths = r.urls.map((u) => new URL(u).host + new URL(u).pathname);
    for (const want of ["beautica.app/", "beautica.app/privacy", "beautica.app/.well-known/assetlinks.json", "www.beautica.app/privacy"]) assert.ok(paths.includes(want), `${want} not requested: ${paths}`);
    assert.ok(paths.some((p) => /^beautica\.app\/book\/smoke-[0-9a-f]{12}$/.test(p)), "random unknown /book slug");
    assert.ok(paths.some((p) => /^beautica\.app\/smoke-[0-9a-f]{12}$/.test(p)), "random unknown path");
  });
  test("the origin argument is honoured and a trailing slash is trimmed", () => {
    const r = smoke({}, "https://staging.example.test/");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /https:\/\/staging\.example\.test, attempt/);
    assert.ok(r.urls.some((u) => u.startsWith("https://www.staging.example.test/privacy")), r.urls.join());
  });
});

describe("smoke.sh: each check fails the run on its own (one behaviour per test)", () => {
  const fails = (env, re) => {
    const r = smoke(env);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, re);
    assert.match(r.out, /::error::smoke FAILED on https:\/\/beautica\.app: consider a rollback/);
    return r;
  };
  test("/ not 200", () => fails({ FAKE_STATUS: "/=500" }, /GET \/: expected 200, got 500/));
  test("/privacy not 200", () => fails({ FAKE_STATUS: "/privacy=404" }, /GET \/privacy: expected 200, got 404/));
  test("assetlinks.json not 200", () => fails({ FAKE_STATUS: "/.well-known/assetlinks.json=404" }, /assetlinks\.json: expected 200, got 404/));
  test("an unknown path answers 200 instead of the static 404", () => fails({ FAKE_STATUS: "/smoke-*=200" }, /GET \/<unknown>: expected 404, got 200/));
  test("an unknown /book slug is a 5xx (the Worker is down) instead of a clean 404", () => fails({ FAKE_STATUS: "/book/smoke-*=502" }, /GET \/book\/<unknown> \(Worker\): expected 404, got 502/));
  test("www does not redirect with a 301 to the apex, same path", () => {
    fails({ FAKE_WWW: "302 https://beautica.app/privacy" }, /www redirect: expected '301 https:\/\/beautica\.app\/privacy', got '302/);
    fails({ FAKE_WWW: "301 https://beautica.app/" }, /www redirect/);
  });
  test("each missing security header is named", () => {
    for (const h of ["content-security-policy", "strict-transport-security", "x-content-type-options", "referrer-policy", "permissions-policy"])
      fails({ FAKE_DROP_HEADER: h }, new RegExp(`header missing on /: ${h}`, "i"));
  });
  test("a CSP without frame-ancestors 'none'", () => fails({ FAKE_CSP_NO_FRAME: "1" }, /CSP on \/ lacks frame-ancestors 'none'/));
  test("several failures are all listed (not just the first)", () => {
    const r = fails({ FAKE_STATUS: "/=500,/privacy=500" }, /GET \/: expected 200, got 500/);
    assert.match(r.out, /::error::smoke: GET \/privacy: expected 200, got 500/);
  });
  test("an unreachable host (curl prints nothing / fails) counts as 000, never as a pass", () => {
    const r = smoke({ FAKE_STATUS: "/=000" });
    assert.equal(r.status, 1, r.out);
  });
});

describe("smoke.sh: retries (a deploy still propagating)", () => {
  test("SMOKE_ATTEMPTS=2: a first pass that fails and a second that passes -> exit 0, reports attempt 2/2, ran the list twice", () => {
    const r = smoke({ SMOKE_ATTEMPTS: "2", FAKE_HOME_FAILS: "1" });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /attempt 1\/2 failed/);
    assert.match(r.out, /smoke OK \(https:\/\/beautica\.app, attempt 2\/2\)/);
  });
  test("the default is ONE attempt: the same flake fails the run", () => {
    const r = smoke({ FAKE_HOME_FAILS: "1" });
    assert.equal(r.status, 1, r.out);
    assert.doesNotMatch(r.out, /attempt 2/);
  });
  test("attempts exhausted -> exit 1 after exactly N passes", () => {
    const r = smoke({ SMOKE_ATTEMPTS: "3", FAKE_STATUS: "/=500" });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.urls.filter((u) => new URL(u).pathname === "/" && !u.includes("www.")).length, 6, "GET / and the header probe, three times each");
  });
});

describe("smoke.sh: Cloudflare bot protection and the bypass header", () => {
  const BLOCKED = "::error::smoke blocked by Cloudflare bot protection (cf-mitigated: challenge), not a site outage; see README § Rollback";
  test("a 403 WITH `cf-mitigated: challenge` -> exit 1 and the bot-protection error (no 'consider a rollback' line)", () => {
    const r = smoke({ FAKE_CHALLENGE: "/" });
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.split("\n").includes(BLOCKED), r.out);
    assert.doesNotMatch(r.out, /consider a rollback/);
  });
  test("a challenge on any other checked path (not only `/`) is reported the same way", () => {
    const r = smoke({ FAKE_CHALLENGE: "/privacy" });
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes(BLOCKED), r.out);
  });
  test("a plain 403 WITHOUT the header stays an ordinary failure (fail closed, rollback hint, no bot-protection claim)", () => {
    const r = smoke({ FAKE_STATUS: "/=403" });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /GET \/: expected 200, got 403/);
    assert.match(r.out, /consider a rollback/);
    assert.doesNotMatch(r.out, /bot protection/);
  });
  test("a challenge does not stick: a later attempt that passes exits 0", () => {
    // FAKE_HOME_FAILS answers 503 WITHOUT the header; a clean second attempt passes and prints no bot-protection error.
    const r = smoke({ SMOKE_ATTEMPTS: "2", FAKE_HOME_FAILS: "1" });
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.out, /bot protection/);
  });
  test("SMOKE_BYPASS_TOKEN set: every request (status probes, www, header probe) carries `X-Beautica-Smoke: <token>`; the token is never printed", () => {
    const token = "smoke-test-token";
    for (const env of [{}, { FAKE_STATUS: "/=500" }, { FAKE_CHALLENGE: "/" }]) {
      const r = smoke({ ...env, SMOKE_BYPASS_TOKEN: token });
      assert.ok(r.headers.length >= r.urls.length, `${r.headers.length} headers for ${r.urls.length} requests`);
      assert.ok(r.headers.every((h) => h === `X-Beautica-Smoke: ${token}`), r.headers.join("|"));
      assert.ok(!r.out.includes(token), "the token leaked into the output");
    }
  });
  test("SMOKE_BYPASS_TOKEN unset or empty: no X-Beautica-Smoke header on any request", () => {
    for (const env of [{}, { SMOKE_BYPASS_TOKEN: "" }]) assert.deepEqual(smoke(env).headers, []);
  });
});

const PRT_GUARD = process.env.CI_PRT_GUARD_SCRIPT ?? join(ROOT, "scripts/forbid_pull_request_target_outside_promotion.sh");

describe("shell scripts: source guard", () => {
  // `grep -q` exits at the first match; the writer can then get SIGPIPE and `pipefail` turns a match into a failure (a rare, false "header missing").
  // Timing cannot pin that deterministically, so the source is pinned instead: nothing pipes into a quiet grep (use a here-string).
  for (const [name, path] of [["smoke.sh", SMOKE], ["forbid_pull_request_target_outside_promotion.sh", PRT_GUARD]]) test(`${name}: no pipe into a quiet grep`, () => {
    const code = readFileSync(path, "utf8")
      .replace(/^\s*#.*$/gm, "")
      .replace(/\\\n/g, " ")
      .replace(/(?<!\|)(\|&?)[ \t]*\n/g, "$1 ");
    const piped = code.split("\n").filter((line) =>
      line.split(/(?<!\|)\|(?!\|)&?/).slice(1).some((seg) => {
        const cmd = seg.split(/&&|\|\||;|\)/)[0].trim().split(/\s+/);
        return /^[ef]?grep$/.test(cmd[0]) && cmd.some((a) => /^(-[a-zA-Z]*q[a-zA-Z]*|--quiet|--silent)$/.test(a));
      }),
    );
    assert.deepEqual(piped, []);
  });
});

describe("dependabot.yml: weekly, into dev, cooled down, grouped", () => {
  const text = readFileSync(DEPENDABOT, "utf8");
  const body = text.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  const blocks = body.split(/^  - (?=package-ecosystem:)/m).slice(1);
  const eco = (name) => blocks.find((b) => b.startsWith(`package-ecosystem: ${name}`));
  test("version 2 and exactly the two ecosystems this repo has (github-actions, npm)", () => {
    assert.match(body, /^version: 2$/m);
    assert.deepEqual(blocks.map((b) => /^package-ecosystem: (\S+)/.exec(b)[1]).sort(), ["github-actions", "npm"]);
  });
  test("every ecosystem targets `dev` (never main: a Dependabot PR into main would bypass the dev -> main promotion flow)", () => {
    assert.ok(!/target-branch:\s*main/.test(body));
    for (const b of blocks) assert.match(b, /^    target-branch: dev$/m, b.split("\n")[0]);
  });
  test("every ecosystem is weekly, rooted at /, with a bounded PR limit", () => {
    for (const b of blocks) {
      assert.match(b, /^    directory: \/$/m);
      assert.match(b, /^      interval: weekly$/m);
      const n = Number(/open-pull-requests-limit: (\d+)/.exec(b)?.[1]);
      assert.ok(n >= 1 && n <= 5, `open-pull-requests-limit ${n}`);
    }
  });
  test("cooldown: >= 7 days for a release, >= 14 for a major (supply-chain window)", () => {
    for (const b of blocks) {
      assert.ok(Number(/default-days: (\d+)/.exec(b)?.[1]) >= 7, `default-days in ${b.split("\n")[0]}`);
      assert.ok(Number(/semver-major-days: (\d+)/.exec(b)?.[1]) >= 14, `semver-major-days in ${b.split("\n")[0]}`);
    }
  });
  test("minor + patch are grouped into one PR per ecosystem; a major is NOT in the group (it opens its own PR)", () => {
    for (const b of blocks) {
      assert.match(b, /^    groups:\n/m);
      assert.match(b, /update-types: \[minor, patch\]/);
      assert.ok(!/update-types:.*major/.test(b), "major must not be grouped");
    }
    assert.match(eco("npm"), /npm-minor-patch:/);
    assert.match(eco("github-actions"), /actions-minor-patch:/);
  });
  test("labels and conventional commit prefixes: dependencies / chore(ci) / chore(deps)", () => {
    assert.match(eco("github-actions"), /prefix: "chore\(ci\)"/);
    assert.match(eco("npm"), /prefix: "chore\(deps\)"/);
    for (const b of blocks) assert.match(b, /labels: \[dependencies\]/);
  });
});
