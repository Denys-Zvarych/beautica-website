// scripts/ci/smoke.sh (post-deploy smoke of the LIVE site) and .github/dependabot.yml: behaviour and shape. Pure Node + bash: a fake `curl` first on PATH
// answers every request, so nothing touches the network and no server or build is needed.
//   - smoke.sh: every documented check fails the run on its own, a passing site exits 0, retries ask only the failed checks again, every failure is annotated
//   - dependabot.yml: weekly, into `dev` (never main), 7/14-day cooldown, minor+patch grouped, both ecosystems
//   - source guard: smoke.sh and the pull_request_target guard never pipe into a quiet grep
// Falsification hooks (so a mutated COPY can be tested without touching the product files): CI_SMOKE_SCRIPT, CI_DEPENDABOT_FILE, CI_PRT_GUARD_SCRIPT.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./helpers/env.mjs";

const SMOKE = process.env.CI_SMOKE_SCRIPT ?? join(ROOT, "scripts/ci/smoke.sh");
const DEPENDABOT = process.env.CI_DEPENDABOT_FILE ?? join(ROOT, ".github/dependabot.yml");

// The fake curl: answers like a healthy beautica.app, API and photo host unless FAKE_* env says otherwise; logs one JSON line per request
// (address, method, headers, --max-time). A request = one log line, so "who got which header" can be asserted.
//   FAKE_STATUS="/privacy=500,/book/smoke-*=502,api.beautica.app/api/v1/app/config=500"   status by path (apex) or host+path (others); prefix*
//   FAKE_WWW="302 https://beautica.app/privacy"   www answer           FAKE_DROP_HEADER=x-content-type-options   leave one header out
//   FAKE_CSP_NO_FRAME=1          FAKE_HOME_FAILS=N  the first `/` requests answer 503 (a deploy still propagating)
//   FAKE_CHALLENGE="/"           paths (comma list, exact) answered 403 WITH `cf-mitigated: challenge`
//   FAKE_KEY / FAKE_API          what the unknown link's page says (default: what the script expects)     FAKE_NO_ATTR=data-api
//   FAKE_CANCEL_API / FAKE_CANCEL_CSP_API / FAKE_CANCEL_CACHE    the cancel page
//   FAKE_CORS_ORIGIN / FAKE_CORS_METHODS / FAKE_CORS_HEADERS     the preflight answer
//   FAKE_LINKS (body of assetlinks.json)   FAKE_LINKS_TYPE       FAKE_CATEGORIES (body)   FAKE_ICON_TYPE       FAKE_HANG=host  never answers
const FAKE_CURL = `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
const e = process.env;
const url = a.find((x) => /^https?:\\/\\//.test(x));
const u = new URL(url);
const opt = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : null);
// Like real curl, -H @file sends the lines of the file.
const headerArgs = a.flatMap((x, i) => (x === "-H" ? [a[i + 1]] : []));
const headers = headerArgs.flatMap((h) => (h.startsWith("@") ? fs.readFileSync(h.slice(1), "utf8").split("\\n").filter(Boolean) : [h]));
const headerFiles = headerArgs.filter((h) => h.startsWith("@")).map((h) => ({ path: h.slice(1), text: fs.readFileSync(h.slice(1), "utf8"), mode: fs.statSync(h.slice(1)).mode & 0o777 }));
// The temp dir stops being writable while the script runs (FAKE_RO_AT = the path that does it, FAKE_RW_AT = the path that undoes it).
if (e.FAKE_RO_AT === u.pathname) fs.chmodSync(require("node:path").dirname(opt("-D")), 0o500);
if (e.FAKE_RW_AT === u.pathname) fs.chmodSync(require("node:path").dirname(opt("-D")), 0o700);
const method = opt("-X") ?? "GET";
const maxTime = Number(opt("--max-time"));
// Like real curl: without -g a [1-3] range in the address is several requests.
const range = a.includes("-g") ? null : /\\[(\\d)-(\\d)\\]/.exec(url);
for (let n = range ? Number(range[1]) : 0; n <= (range ? Number(range[2]) : 0); n++) {
  fs.appendFileSync(e.FAKE_LOG, JSON.stringify({ url: range ? url.replace(range[0], n) : url, method, headers, args: a, headerFiles, maxTime, maxSize: Number(opt("--max-filesize")) }) + "\\n");
}
if (u.host === e.FAKE_HANG) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, maxTime * 1000);
  process.stdout.write("000 ");
  process.exit(28);
}
const site = u.host === "beautica.app" || u.host === "staging.example.test";
const API = "https://api.beautica.app";
const out = (code, h = [], body = "", redirect = "") => {
  if (opt("-D")) fs.writeFileSync(opt("-D"), ["HTTP/2 " + code, ...h].join("\\r\\n") + "\\r\\n\\r\\n");
  if (opt("-o") && opt("-o") !== "/dev/null") fs.writeFileSync(opt("-o"), body);
  process.stdout.write(code + " " + redirect);
  process.exit(0);
};
if (u.host.startsWith("www.")) {
  const [code, redirect] = (e.FAKE_WWW ?? "301 https://" + u.host.slice(4) + u.pathname).split(" ");
  out(code, [], "", redirect);
}
const over = Object.fromEntries((e.FAKE_STATUS ?? "").split(",").filter(Boolean).map((p) => p.split("=")));
const key = site ? u.pathname : u.host + u.pathname;
const override = Object.entries(over).find(([k]) => k === key || (k.endsWith("*") && key.startsWith(k.slice(0, -1))))?.[1];
if (site && (e.FAKE_CHALLENGE ?? "").split(",").includes(u.pathname)) out("403", ["cf-mitigated: challenge"]);
const security = (connect) => {
  const csp = e.FAKE_CSP_NO_FRAME ? "default-src 'self'; connect-src 'self' " + connect + ";" : "default-src 'self'; connect-src 'self' " + connect + "; frame-ancestors 'none'";
  return ["content-security-policy: " + csp, "strict-transport-security: max-age=63072000", "x-content-type-options: nosniff", "referrer-policy: strict-origin-when-cross-origin", "permissions-policy: camera=()"]
    .filter((l) => !e.FAKE_DROP_HEADER || !l.startsWith(e.FAKE_DROP_HEADER + ":"));
};
let code = "404", h = [], body = "";
if (site) {
  h = security(API);
  if (u.pathname === "/" || u.pathname === "/privacy") {
    code = "200";
    if (u.pathname === "/" && e.FAKE_HOME_FAILS) {
      const n = fs.existsSync(e.FAKE_HOME_COUNT) ? Number(fs.readFileSync(e.FAKE_HOME_COUNT, "utf8")) : 0;
      fs.writeFileSync(e.FAKE_HOME_COUNT, String(n + 1));
      if (n < Number(e.FAKE_HOME_FAILS)) code = "503";
    }
  } else if (u.pathname === "/.well-known/assetlinks.json") {
    code = "200";
    h.push("content-type: " + (e.FAKE_LINKS_TYPE ?? "application/json"));
    body = e.FAKE_LINKS ?? fs.readFileSync(e.FAKE_LINKS_FILE, "utf8");
  } else if (u.pathname.startsWith("/book/")) {
    const attrs = { "data-api": e.FAKE_API ?? API, "data-site-key": e.FAKE_KEY ?? e.FAKE_EXPECTED_KEY };
    body = '<main class="phone" id="main"' + Object.entries(attrs).filter(([k]) => k !== e.FAKE_NO_ATTR).map(([k, v]) => " " + k + '="' + v + '"').join("") + "></main>";
  } else if (u.pathname.startsWith("/c/")) {
    code = "200";
    h = security(e.FAKE_CANCEL_CSP_API ?? API);
    h.push("cache-control: " + (e.FAKE_CANCEL_CACHE ?? "no-store"));
    body = '<div id="cancel-root" data-api="' + (e.FAKE_CANCEL_API ?? API) + '"></div>';
  }
} else if (u.host === "api.beautica.app") {
  code = "200";
  if (method === "OPTIONS") h = ["access-control-allow-origin: " + (e.FAKE_CORS_ORIGIN ?? headers.find((x) => x.startsWith("Origin: ")).slice(8)), "access-control-allow-methods: " + (e.FAKE_CORS_METHODS ?? "GET,POST,OPTIONS"), "access-control-allow-headers: " + (e.FAKE_CORS_HEADERS ?? "authorization, content-type")];
  else if (u.pathname.endsWith("/approved")) body = e.FAKE_CATEGORIES ?? JSON.stringify({ success: true, data: [{ name: "A", iconUrl: null }, { name: "B", iconUrl: "https://media.beautica.app/catalog/b.svg" }, { name: "C", iconUrl: "https://media.beautica.app/catalog/c.svg" }] });
} else if (u.host === "media.beautica.app") {
  code = "200";
  h = ["content-type: " + (e.FAKE_ICON_TYPE ?? "image/svg+xml")];
} else code = "000";
out(override ?? code, h, body);
`;

const LINKS = join(ROOT, "public/.well-known/assetlinks.json");
/** The key the script expects, read from its one line: the fake page shows it, so every behaviour is tested whatever the key is. */
const EXPECTED_KEY = /^SITE_KEY="([^"]*)"/m.exec(readFileSync(SMOKE, "utf8"))?.[1];

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "ci-smoke-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/curl"), FAKE_CURL);
  chmodSync(join(dir, "bin/curl"), 0o755);
});
after(() => rmSync(dir, { recursive: true, force: true }));

let seq = 0;
const smoke = (env = {}, ...args) => smokeAt(SMOKE, env, ...args);
const smokeAt = (script, env = {}, ...args) => {
  const id = ++seq;
  const log = join(dir, `log-${id}`);
  writeFileSync(log, "");
  const started = Date.now();
  const r = spawnSync("bash", [script, ...args], { encoding: "utf8", timeout: 30_000, env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_LOG: log, FAKE_HOME_COUNT: join(dir, `count-${id}`), FAKE_LINKS_FILE: LINKS, FAKE_EXPECTED_KEY: EXPECTED_KEY, SMOKE_DELAY: "0", ...env } });
  const requests = readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  return { status: r.status, out: `${r.stdout}\n${r.stderr}`, requests, urls: requests.map((x) => x.url), headers: requests.flatMap((x) => x.headers), ms: Date.now() - started };
};

const ROLLBACK = /::error::smoke FAILED on https:\/\/beautica\.app: consider a rollback/;
const NOT_SITE = /::error::smoke FAILED: not the website: look at the API \/ Cloudflare/;
const hostPath = (u) => new URL(u).host + new URL(u).pathname;
const asked = (r, re) => r.urls.filter((u) => re.test(hostPath(u))).length;

describe("smoke.sh: a healthy site", () => {
  test("every check passes -> exit 0, `smoke OK`, the log names the key and API address, and it asked exactly the documented addresses, once each", () => {
    const r = smoke();
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /smoke OK \(https:\/\/beautica\.app, attempt 1\/1\)/);
    assert.ok(r.out.includes(`checked: bot check key ${EXPECTED_KEY}, API address https://api.beautica.app`), r.out);
    const got = r.requests.map((x) => `${x.method} ${hostPath(x.url).replace(/smoke-[0-9a-f]{12}$/, "smoke-*").replace(/\/r\/[0-9a-f]{20}$/, "/r/*")}`).sort();
    assert.deepEqual(got, [
      "GET api.beautica.app/api/v1/app/config",
      "GET api.beautica.app/api/v1/service-categories/approved",
      "GET beautica.app/",
      "GET beautica.app/",
      "GET beautica.app/.well-known/assetlinks.json",
      "GET beautica.app/book/smoke-*",
      "GET beautica.app/c/AAAAAAAAAAAAAAAA",
      "GET beautica.app/privacy",
      "GET beautica.app/r/*",
      "GET beautica.app/smoke-*",
      "GET media.beautica.app/catalog/b.svg",
      "GET www.beautica.app/privacy",
      "OPTIONS api.beautica.app/api/v1/book/otp/send",
    ]);
    const preflight = r.requests.find((x) => x.method === "OPTIONS");
    assert.deepEqual(preflight.headers, ["Origin: https://beautica.app", "Access-Control-Request-Method: POST", "Access-Control-Request-Headers: authorization,content-type"]);
    assert.ok(r.requests.every((x) => x.maxTime === 10), "10 s per call");
    assert.ok(r.requests.every((x) => x.maxSize === 2_000_000), "answers are capped");
  });
  test("the origin argument is honoured and a trailing slash is trimmed", () => {
    const r = smoke({}, "https://staging.example.test/");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /https:\/\/staging\.example\.test, attempt/);
    assert.ok(r.urls.some((u) => u.startsWith("https://www.staging.example.test/privacy")), r.urls.join());
  });
  test("an answer without any icon is green, says so, and asks the photo host nothing", () => {
    for (const data of [[], [{ name: "A", iconUrl: null }]]) {
      const r = smoke({ FAKE_CATEGORIES: JSON.stringify({ success: true, data }) });
      assert.equal(r.status, 0, r.out);
      assert.match(r.out, /^no icon, photo host not checked$/m);
      assert.equal(asked(r, /^media\./), 0);
    }
  });
});

describe("smoke.sh: each check fails the run on its own (one behaviour per test)", () => {
  /** Red, every `::error::smoke:` line is one of `res`, and the closing words are those of the failing side. */
  const red = (env, res, side) => {
    const r = smoke(env);
    assert.equal(r.status, 1, r.out);
    const errors = r.out.split("\n").filter((l) => l.startsWith("::error::smoke: "));
    for (const re of res) assert.match(errors.join("\n"), re, r.out);
    assert.equal(errors.length, res.length, r.out);
    (side === "site" ? assert.match : assert.doesNotMatch)(r.out, ROLLBACK, r.out);
    (side === "api" ? assert.match : assert.doesNotMatch)(r.out, NOT_SITE, r.out);
    return r;
  };
  const site = (env, ...res) => red(env, res, "site");
  const api = (env, ...res) => red(env, res, "api");

  test("/ not 200", () => site({ FAKE_STATUS: "/=500" }, /GET \/: expected 200, got 500/));
  test("/privacy not 200", () => site({ FAKE_STATUS: "/privacy=404" }, /GET \/privacy: expected 200, got 404/));
  test("an unknown path answers 200 instead of the static 404", () => site({ FAKE_STATUS: "/smoke-*=200" }, /GET \/<unknown>: expected 404, got 200/));
  test("www does not redirect with a 301 to the apex, same path", () => {
    site({ FAKE_WWW: "302 https://beautica.app/privacy" }, /www redirect: expected '301 https:\/\/beautica\.app\/privacy', got '302/);
    site({ FAKE_WWW: "301 https://beautica.app/" }, /www redirect/);
  });
  test("each missing security header is named", () => {
    for (const h of ["strict-transport-security", "x-content-type-options", "referrer-policy", "permissions-policy"])
      assert.match(smoke({ FAKE_DROP_HEADER: h }).out, new RegExp(`header missing on /: ${h}`), h);
    assert.match(smoke({ FAKE_DROP_HEADER: "content-security-policy" }).out, /header missing on \/: content-security-policy/);
  });
  test("a CSP without frame-ancestors 'none'", () => site({ FAKE_CSP_NO_FRAME: "1" }, /CSP on \/ lacks frame-ancestors 'none'/));
  test("several failures are all listed (not just the first)", () => site({ FAKE_STATUS: "/=500,/privacy=500" }, /GET \/: expected 200, got 500/, /GET \/privacy: expected 200, got 500/));
  test("an unreachable host counts as 000, never as a pass", () => assert.equal(smoke({ FAKE_STATUS: "/=000" }).status, 1));

  describe("the page of the unknown link (D3)", () => {
    test("200, 502 or 503 instead of 404", () => {
      site({ FAKE_STATUS: "/book/smoke-*=200" }, /GET \/book\/<unknown> \(Worker\): expected 404, got 200/);
      site({ FAKE_STATUS: "/book/smoke-*=502" }, /expected 404, got 502/);
      site({ FAKE_STATUS: "/book/smoke-*=503" }, /expected 404, got 503/);
    });
    test("no bot check key", () => site({ FAKE_KEY: "" }, /data-site-key is '\.\.\.' \(0 characters\), expected/));
    test("another well-formed key", () => site({ FAKE_KEY: "0x4AAAAAAAanotherKey00000" }, /data-site-key is '0x4AAAAA\.\.\.' \(25 characters\)/));
    test("a test key", () => site({ FAKE_KEY: "1x00000000000000000000AA" }, /data-site-key is '1x000000\.\.\.' \(24 characters\)/));
    test("another API address", () => {
      site({ FAKE_API: "https://beautica-backend-staging.up.railway.app" }, /data-api is 'https:\/\/\.\.\.' \(47 characters\)/);
      site({ FAKE_API: "https://api.beautica.app.evil.test" }, /data-api is /);
    });
    test("an attribute that is missing", () => {
      for (const attr of ["data-api", "data-site-key"]) site({ FAKE_NO_ATTR: attr }, new RegExp(`booking page: ${attr} is missing`));
    });
  });

  describe("the API and the photo host (D4, D8): the words say it is not the website", () => {
    test("app/config 500", () => api({ FAKE_STATUS: "api.beautica.app/api/v1/app/config=500" }, /app\/config: expected 200, got 500/));
    test("with the API down, the 503 of our own pages is the API's too (no rollback advice)", () =>
      api({ FAKE_STATUS: "api.beautica.app/*=503,/book/smoke-*=503,/r/*=503" }, /app\/config: expected 200, got 503/, /CORS preflight: expected 200/, /service-categories\/approved: expected 200/, /\/book\/<unknown> \(Worker\): expected 404, got 503/, /\/r\/<made-up>: expected 404, got 503/));
    test("preflight refused", () => api({ FAKE_STATUS: "api.beautica.app/api/v1/book/otp/send=403" }, /CORS preflight: expected 200, got 403/));
    test("preflight for another origin", () => api({ FAKE_CORS_ORIGIN: "https://www.beautica.app" }, /does not allow the origin https:\/\/beautica\.app/));
    test("two Access-Control-Allow-Origin headers (a browser refuses that)", () =>
      api({ FAKE_CORS_ORIGIN: "https://beautica.app\r\naccess-control-allow-origin: https://beautica.app" }, /does not allow the origin/));
    test("preflight without POST", () => api({ FAKE_CORS_METHODS: "GET,OPTIONS" }, /POST is not allowed/));
    test("preflight without `authorization`", () => api({ FAKE_CORS_HEADERS: "content-type" }, /header authorization is not allowed/));
    test("preflight without `content-type`", () => api({ FAKE_CORS_HEADERS: "Authorization" }, /header content-type is not allowed/));
    test("categories 500", () => api({ FAKE_STATUS: "api.beautica.app/api/v1/service-categories/approved=500" }, /approved: expected 200, got 500/));
    test("categories answer without a data list", () => api({ FAKE_CATEGORIES: "<html>" }, /no data list/));
    test("icon on another host: red, and that address is never asked", () => {
      for (const iconUrl of ["https://evil.example.test/a.svg", "https://media.beautica.app.evil.test/a.svg"]) {
        const r = api({ FAKE_CATEGORIES: JSON.stringify({ data: [{ iconUrl }] }) }, /category icon is not on https:\/\/media\.beautica\.app/);
        assert.ok(!r.urls.includes(iconUrl));
      }
    });
    test("a bracketed icon address is one request, not a curl range", () => {
      const r = smoke({ FAKE_CATEGORIES: JSON.stringify({ data: [{ iconUrl: "https://media.beautica.app/a[1-3].svg" }] }) });
      assert.equal(asked(r, /^media\./), 1, r.urls.join());
    });
    test("icon 404", () => api({ FAKE_STATUS: "media.beautica.app/*=404" }, /category icon: expected 200, got 404/));
    test("icon that is not an image", () => api({ FAKE_ICON_TYPE: "text/html" }, /category icon is not an image/));
  });

  describe("cancel page, review link, assetlinks.json (D8)", () => {
    test("/c not 200", () => site({ FAKE_STATUS: "/c/*=404" }, /GET \/c\/<made-up>: expected 200, got 404/));
    test("/c with another data-api", () => site({ FAKE_CANCEL_API: "https://other.example.test" }, /cancel page: data-api is not/));
    test("/c with another API in the CSP", () => site({ FAKE_CANCEL_CSP_API: "https://api.beautica.app.evil.test" }, /cancel page: CSP connect-src/));
    test("/c that may be cached", () => site({ FAKE_CANCEL_CACHE: "public, max-age=300" }, /cancel page: not no-store/));
    test("/r 503 or 500 instead of 404", () => {
      site({ FAKE_STATUS: "/r/*=503" }, /GET \/r\/<made-up>: expected 404, got 503/);
      site({ FAKE_STATUS: "/r/*=500" }, /expected 404, got 500/);
    });
    test("assetlinks.json 404 or redirected", () => {
      site({ FAKE_STATUS: "/.well-known/assetlinks.json=404" }, /assetlinks\.json: expected 200, got 404/);
      site({ FAKE_STATUS: "/.well-known/assetlinks.json=301" }, /assetlinks\.json: expected 200, got 301/);
    });
    test("assetlinks.json not served as JSON", () => site({ FAKE_LINKS_TYPE: "text/html" }, /not served as JSON/));
    test("a fingerprint lost or an old one in the live file", () => {
      const all = readFileSync(LINKS, "utf8");
      const first = /(?:[0-9A-F]{2}:){31}[0-9A-F]{2}/.exec(all)[0];
      site({ FAKE_LINKS: all.replace(first, "") }, /live file differs/);
      site({ FAKE_LINKS: all.replace(first, "00:".repeat(31) + "00") }, /live file differs/);
    });
    test("another package name or relation with the same fingerprints", () => {
      const all = readFileSync(LINKS, "utf8");
      site({ FAKE_LINKS: all.replace("com.beautica.app", "com.evil.app") }, /live file differs/);
      site({ FAKE_LINKS: all.replace("handle_all_urls", "get_login_creds") }, /live file differs/);
    });
    test("the same file with other whitespace is green", () => assert.equal(smoke({ FAKE_LINKS: JSON.stringify(JSON.parse(readFileSync(LINKS, "utf8"))) }).status, 0));
    test("the repository's assetlinks.json missing from the checkout is red, not skipped", () => {
      const tree = mkdtempSync(join(dir, "tree-"));
      mkdirSync(join(tree, "scripts/ci"), { recursive: true });
      for (const f of ["smoke.sh", "smoke-page.sh"]) copyFileSync(join(ROOT, "scripts/ci", f), join(tree, "scripts/ci", f));
      const r = smokeAt(join(tree, "scripts/ci/smoke.sh"));
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /repository's file is missing/);
      rmSync(join(tree, "scripts/ci/smoke-page.sh"));
      assert.match(smokeAt(join(tree, "scripts/ci/smoke.sh")).out, /smoke-page\.sh is missing/);
    });
  });
});

describe("smoke.sh: live text cannot command the public log", () => {
  const bad = "\r::cmd::x##[cmd]:::y";
  for (const [name, env] of [
    ["redirect", { FAKE_WWW: `301 https://x.test/${bad}` }],
    ["site key", { FAKE_KEY: bad }],
    ["icon address", { FAKE_CATEGORIES: JSON.stringify({ data: [{ iconUrl: "https://evil.test/\u007f::cmd::##[cmd]" }] }) }],
  ]) test(`${name}: no CR, no command, no \`##[\``, () => {
    const r = smoke(env);
    assert.equal(r.status, 1, r.out);
    assert.doesNotMatch(r.out, /[\r\x7f]|##\[|::cmd/);
    for (const line of r.out.split("\n")) assert.match(line, /^(?!::(?!error::smoke))/, line);
  });
  test("a long live value is capped, and a wrong key is never printed whole", () => {
    const long = smoke({ FAKE_WWW: `301 https://x.test/${"a".repeat(5000)}` });
    assert.ok(long.out.split("\n").every((l) => l.length < 340), "capped");
    const secret = "0x4AAAAAAAsecretPastedByMistake123456";
    const r = smoke({ FAKE_KEY: secret });
    assert.ok(!r.out.includes(secret.slice(0, 12)), r.out);
  });
});

describe("smoke.sh: the expected key (D12)", () => {
  test("the key in the script has the form of a real Turnstile site key and is no test key", () => {
    assert.match(EXPECTED_KEY, /^0x4[A-Za-z0-9_-]{19,29}$/, `the key in scripts/ci/smoke.sh is '${EXPECTED_KEY}': put the live key there (data-site-key on https://beautica.app/book/<made-up>)`);
    assert.doesNotMatch(EXPECTED_KEY, /^[123]x/);
  });
});

describe("smoke.sh: retries (a deploy still propagating)", () => {
  test("SMOKE_ATTEMPTS=2: a first pass that fails and a second that passes -> exit 0, reports attempt 2/2", () => {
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
  test("only the failed checks are asked again", () => {
    const r = smoke({ SMOKE_ATTEMPTS: "3", FAKE_STATUS: "/privacy=500" });
    assert.equal(r.status, 1, r.out);
    assert.equal(asked(r, /^beautica\.app\/privacy$/), 3);
    for (const re of [/^beautica\.app\/book\//, /^beautica\.app\/c\//, /^www\./, /\/app\/config$/, /^media\./]) assert.equal(asked(r, re), 1, String(re));
    assert.equal(asked(r, /^beautica\.app\/$/), 2, "GET / and the header probe, once each");
  });
  // The deadline leaves seconds for the nine site requests made before the API is asked (each is a process start): a shorter one fails on a loaded machine.
  test("an API that hangs in every round: the script ends by itself at its deadline and names the failures", () => {
    const r = smoke({ FAKE_HANG: "api.beautica.app", SMOKE_ATTEMPTS: "12", SMOKE_DELAY: "15", SMOKE_DEADLINE: "8" });
    assert.equal(r.status, 1, r.out);
    assert.ok(r.ms < 25_000, `${r.ms} ms`);
    assert.match(r.out, /out of time after 8s: nothing more is asked/);
    assert.match(r.out, /::error::smoke: .*app\/config/);
    assert.match(r.out, /::error::smoke: CORS preflight|::error::smoke: preflight: not asked/);
    assert.match(r.out, NOT_SITE);
    assert.doesNotMatch(r.out, ROLLBACK);
    assert.ok(r.requests.every((x) => x.maxTime >= 1 && x.maxTime <= 8), "no call goes past the deadline");
  });
  test("the pause before a retry never runs past the deadline, and the earlier failure is the one reported", () => {
    const r = smoke({ FAKE_STATUS: "api.beautica.app/api/v1/app/config=500", SMOKE_ATTEMPTS: "12", SMOKE_DELAY: "60", SMOKE_DEADLINE: "8" });
    assert.equal(r.status, 1, r.out);
    assert.ok(r.ms < 25_000, `${r.ms} ms`);
    assert.equal(asked(r, /\/app\/config$/), 1, "not asked again after the deadline");
    assert.match(r.out, /attempt 2\/12 failed/);
    assert.doesNotMatch(r.out, /attempt 3\/12/);
    assert.match(r.out, /::error::smoke: GET .*app\/config: expected 200, got 500/);
    assert.doesNotMatch(r.out, /not asked/);
  });
  test("the deadline is 7 minutes and a variable cannot lengthen it", () => {
    const s = readFileSync(SMOKE, "utf8");
    assert.match(s, /^DEADLINE="\$\{SMOKE_DEADLINE:-420\}"$/m);
    assert.match(s, /^\[ "\$DEADLINE" -le 420 \] \|\| DEADLINE=420$/m);
  });
  test("a deadline of 0 asks nothing and is red, never green", () => {
    const r = smoke({ SMOKE_DEADLINE: "0" });
    assert.equal(r.status, 1, r.out);
    assert.equal(r.requests.length, 0);
    assert.match(r.out, /not asked, out of time/);
  });
});

describe("smoke.sh: Cloudflare bot protection and the bypass header", () => {
  const BLOCKED = "::error::smoke blocked by Cloudflare bot protection (cf-mitigated: challenge), not a site outage; see README § Rollback";
  test("a 403 WITH `cf-mitigated: challenge` -> exit 1 and the bot-protection error (no 'consider a rollback' line)", () => {
    for (const path of ["/", "/privacy"]) {
      const r = smoke({ FAKE_CHALLENGE: path });
      assert.equal(r.status, 1, r.out);
      assert.ok(r.out.split("\n").includes(BLOCKED), r.out);
      assert.doesNotMatch(r.out, /consider a rollback/);
    }
  });
  test("a plain 403 WITHOUT the header stays an ordinary failure (fail closed, rollback hint, no bot-protection claim)", () => {
    const r = smoke({ FAKE_STATUS: "/=403" });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /GET \/: expected 200, got 403/);
    assert.match(r.out, /consider a rollback/);
    assert.doesNotMatch(r.out, /bot protection/);
  });
  test("SMOKE_BYPASS_TOKEN set: every request to our site carries it, none to the API or the photo host; it is never printed", () => {
    const token = "smoke-test-token";
    for (const env of [{}, { FAKE_STATUS: "/=500" }, { FAKE_CHALLENGE: "/" }]) {
      const r = smoke({ ...env, SMOKE_BYPASS_TOKEN: token });
      for (const q of r.requests) {
        const ours = /^(www\.)?beautica\.app$/.test(new URL(q.url).host);
        assert.equal(q.headers.includes(`X-Beautica-Smoke: ${token}`), ours, q.url);
      }
      assert.ok(asked(r, /^api\./) >= 3 && asked(r, /^media\./) === 1);
      assert.ok(!r.out.includes(token), "the token leaked into the output");
    }
  });
  test("SMOKE_BYPASS_TOKEN goes only to exactly https://beautica.app: no other origin gets it", () => {
    const token = "smoke-test-token";
    for (const origin of ["https://staging.example.test", "http://beautica.app", "https://beautica.app.evil.test", "https://www.beautica.app"])
      assert.deepEqual(smoke({ SMOKE_BYPASS_TOKEN: token }, origin).headers.filter((h) => h.startsWith("X-Beautica")), [], origin);
    assert.ok(smoke({ SMOKE_BYPASS_TOKEN: token }, "https://beautica.app/").headers.includes(`X-Beautica-Smoke: ${token}`));
  });
  test("SMOKE_BYPASS_TOKEN unset or empty: no X-Beautica-Smoke header on any request", () => {
    for (const env of [{}, { SMOKE_BYPASS_TOKEN: "" }]) assert.deepEqual(smoke(env).headers.filter((h) => h.startsWith("X-Beautica")), []);
  });
});

describe("smoke.sh: the token stays off the command line", () => {
  test("no curl argument holds the token; the header file (mode 600) does, and is gone after the run", () => {
    const token = "smoke-test-token";
    const r = smoke({ SMOKE_BYPASS_TOKEN: token });
    assert.equal(r.status, 0, r.out);
    assert.ok(r.requests.every((x) => !x.args.join("\n").includes(token)), "the token is a curl argument");
    const files = r.requests.flatMap((x) => x.headerFiles);
    assert.equal(files.length, r.requests.filter((x) => /^(www\.)?beautica\.app$/.test(new URL(x.url).host)).length);
    for (const f of files) {
      assert.equal(f.text, `X-Beautica-Smoke: ${token}\n`);
      assert.equal(f.mode, 0o600);
      assert.ok(!existsSync(f.path), "left behind");
    }
  });
});

describe("smoke.sh: a temp dir that cannot be used is never green", () => {
  const skip = process.getuid?.() === 0 && "root ignores directory modes";
  /** One run with its own TMPDIR; whatever the script could not delete is made writable again so the suite can remove it. */
  const inOwnTmp = (env) => {
    const base = mkdtempSync(join(dir, "tmp-"));
    const r = smoke({ TMPDIR: base, ...env });
    for (const d of readdirSync(base)) chmodSync(join(base, d), 0o700);
    assert.equal(r.status, 1, r.out);
    assert.doesNotMatch(r.out, /smoke OK/);
    return r;
  };
  test("no temp dir: exit 1 before anything is asked", () => {
    const r = smoke({ TMPDIR: join(dir, "does-not-exist"), FAKE_STATUS: "/=500" });
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /^::error::smoke: no temp dir$/m);
    assert.doesNotMatch(r.out, /smoke OK/);
    assert.equal(r.requests.length, 0);
  });
  test("the dir turns read-only during the run and stays so", { skip }, () => {
    assert.match(inOwnTmp({ FAKE_RO_AT: "/" }).out, /::error::smoke: the temp dir is not writable/);
  });
  test("read-only for a while: the failure lost in that time still fails the run", { skip }, () => {
    const r = inOwnTmp({ FAKE_RO_AT: "/", FAKE_RW_AT: "/catalog/b.svg", FAKE_STATUS: "/privacy=500" });
    assert.match(r.out, /::error::smoke: the temp dir is not writable/);
  });
});

describe("smoke.sh: `%` in an annotation", () => {
  test("is written as %25, so live text cannot add a line break or hide a character", () => {
    const r = smoke({ FAKE_WWW: "301 https://x.test/%0A%25" });
    assert.equal(r.status, 1, r.out);
    const line = r.out.split("\n").find((l) => l.startsWith("::error::smoke: www redirect"));
    assert.ok(line?.includes("https://x.test/%250A%2525'"), r.out);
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
