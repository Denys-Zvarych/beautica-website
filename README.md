# beautica-website

Marketing, legal and booking-link site for Beautica — <https://beautica.app>. Ukrainian only (EN-ready).
Astro 7 (static) + `@astrojs/cloudflare`, hosted as a Cloudflare Worker with static assets (Workers Builds, Worker `beautica-site`).
Plan and decisions: `docs/website-phases/` in the monorepo (README = decisions, `phase-NNN-*.md` = checklists).

## Commands (Node 24, see `.nvmrc`)

```bash
npm ci
npm run dev                          # dev server
npm run build                        # -> dist/client (static site) + Worker config for wrangler
npx wrangler deploy --dry-run        # after a build: proves wrangler.jsonc + assets
npm run check                        # astro check (TypeScript)
node scripts/check-tokens.mjs        # token parity vs ../beautica-mobile (mandatory before every PR)
node scripts/check-responsive.mjs    # 320/360/768/1280 px: no h-scroll, taps >= 48 px (needs Chromium, set CHROMIUM_PATH)
npx html-validate 'dist/client/**/*.html'
lychee --offline --include-fragments --fallback-extensions html --root-dir "$PWD/dist/client" 'dist/client/**/*.html'   # lychee 0.24.2 (GitHub release, sha256-verified)
```

Design tokens live in `src/styles/tokens.css`, derived 1:1 from `beautica-mobile/lib/core/theme/*.dart`; every
line carries `/* @src Dart.Symbol */`. Never edit values by hand without changing the app first.
`src/styles/fonts.css` is hand-written (variable WOFF2 from `@fontsource-variable/*`). Icons/OG image: `node scripts/generate-assets.mjs`.

## Release gate: no `TODO(owner)` placeholders

The legal pages render the operator name and details from `src/config/legal.mjs` (`OPERATOR_NAME`, `OPERATOR_DETAILS`), which are
`TODO(owner)` until the Play Console developer exists. `node scripts/check-no-todo-owner.mjs` (after `npm run build`) fails when
`TODO(owner)` is left in `LEGAL_VARS` or anywhere in `dist/`. CI runs it only for PRs whose base is `main`, so `dev` PRs stay green
and a release with the placeholder cannot merge. To release: fill the two constants, rebuild, run the script.

## Promotion guard

`.github/workflows/promotion-source.yml` (ported from beautica-mobile) runs on `pull_request_target` and shows a red X when a PR
into `main` is not from `dev` / `hotfix/*` of this repo, or a PR into `dev` is from `main` without a `sync:` title.
The repo is public and the rulesets require the check `Promotion source (dev|main)`, so a red run blocks the merge. It takes effect once it is on `main`
(GitHub runs `pull_request_target` from the default branch). `scripts/forbid_pull_request_target_outside_promotion.sh` (a CI step)
pins its SHA-256: any edit to the workflow must update `EXPECTED_SHA256` in the same PR. `.github/CODEOWNERS` owns `/.github/`.

## Overrides (`package.json`)

- `sharp` -> `0.35.5`: one patched sharp for Astro's image pipeline and our asset script.
- `miniflare` -> `undici 7.30.1`: the pinned `wrangler@4.142.0` pulls `miniflare` which pins `undici@7.29.0`
  (high-severity advisories), and CI runs `npm audit --omit=dev --audit-level=high`. **Remove this override when
  wrangler / `@astrojs/cloudflare` are bumped to a version whose miniflare depends on `undici >= 7.30.1`**
  (check with `npm ls undici` and `npm audit --omit=dev`).
- `miniflare` -> `ws 8.23.4` and `@cloudflare/vite-plugin` -> `ws 8.23.4`: both production paths pin a `ws` with
  high-severity advisories (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525).
  **Remove when wrangler / `@astrojs/cloudflare` bring `ws >= 8.23.4`** (check with `npm ls ws`). Lighthouse's
  dev-only `ws` is not overridden.

## Git flow

Feature branch from `dev` -> PR to `dev` -> release PR `dev` -> `main`. Never push `main` / `dev` directly.
CI (`.github/workflows/ci.yml`) runs on PRs: workflow lint (actionlint + zizmor, pinned binaries), dependency audit, build, `astro check`, lychee (offline), html-validate, token parity, Lighthouse budget.
Cloudflare deploys; CI never does. Dependabot (`.github/dependabot.yml`) opens at most one grouped PR per ecosystem per week into `dev`, with a 7-day release cooldown.
Every job that needs `dist/` builds it itself (no build artifact: a hand-over job was slower than a parallel build). `site`, `responsive`, `e2e`, `e2e_booking` and `lighthouse` run as parallel legs (matrix, `fail-fast: false`, 10 min each).

### CI gate, draft PRs, path skip (phase 055)

- **`CI Gate`** is the one required check (rulesets on `dev` + `main`, with `Scan for secrets` and `Promotion source (dev|main)`). It runs always and
  summarises `changes`, `site`, `responsive`, `e2e`, `e2e_booking`, `lighthouse`: any failure, cancellation or heavy job skipped when it was needed fails it. The scripts
  (`scripts/ci/`: gate, classifier, impact) run from the BASE branch copy (`git archive` of the whole directory). Never require the heavy jobs themselves.
- **Draft PRs** run `site` only; `e2e`, `e2e_booking`, `lighthouse` are deferred and `CI Gate` FAILS with `DEFERRED: draft` (so a draft can never read green).
  Mark the PR ready: all four jobs run on the ready head. A re-run of an old draft run fails closed (`STALE DEFERRED`: the live PR is checked). Label `full-ci` forces the heavy jobs (also on a draft or a docs-only PR): it takes effect on the next push (or close and reopen the PR); a re-run reuses the old event payload and does not see a new label (labeling alone triggers nothing).
- **Path skip**: the heavy jobs are skipped on a ready PR only when EVERY changed file is root `*.md`, `docs/**`, `LICENSE`, `.gitignore`,
  `.github/ISSUE_TEMPLATE/**` or `.claude/**`. Any other file, an empty or unreadable diff or a classifier error runs everything. A PR into `main` (the release) always runs all of it.
- **Impact selection** (`scripts/ci/impact.mjs`): per changed file, the classifier decides which heavy jobs run and how much of each. `src/**` is followed through an import graph to the pages that render it:
  a static page only -> `e2e` with the booking-area specs skipped (`e2e_scope=pages`) + Lighthouse on that page's URL; a booking component -> `e2e` all + `e2e_booking`; an admin page -> the two admin Lighthouse legs;
  CI/classifier scripts, other workflows, check scripts and specs run by `site` -> no heavy job. A path no rule knows, an orphan `src` file, a deleted `src` file, `package*.json`, `public/**`, `wrangler.jsonc` ... -> everything. Outputs: `run_e2e`, `run_e2e_booking`, `run_lighthouse`, `e2e_scope`, `lh_urls`, `lh_admin`, `e2e_exclude`.
  The gate treats a missing output as "needed" (an old base classifier runs everything).
- **Runners**: every job uses `runs-on: ${{ <fork guard> && vars.CI_RUNNER_LINUX || 'ubuntu-latest' }}` (fork PRs always GitHub-hosted; variable unset = `ubuntu-latest`).
  A runner named by the variable must provide `/usr/bin/google-chrome` (the `e2e*` jobs). Pinned by `tests/ci-workflows.test.mjs`.
- `e2e` keeps 2 test files at once (`TEST_CONCURRENCY`). Raising it to 4 is deferred until 10 consecutive green e2e runs prove it (then 3 on a flake).
- Lighthouse stays at 3 runs (median) with unchanged budgets (`tests/ci-workflows.test.mjs` pins the configs and the step lists).
- Gitleaks has no push trigger (rulesets on `dev`/`main` block direct pushes since 2026-11-27); it runs on PRs, weekly (full history) and manually.

## Owner checklist: Cloudflare Worker + domain (one-time, manual, phase 001)

Hosting is a Cloudflare Worker with static assets (`wrangler.jsonc`), built by Workers Builds. Do these in order.
Nothing here touches the mobile or backend repos.

1. `dig MX beautica.app +short` and `dig TXT beautica.app +short`: save the output (it must be identical at the end).
2. Dashboard -> Workers & Pages -> Create -> **Import a repository** -> GitHub `beautica-website`
   (grant the Cloudflare GitHub app access to this repo).
   - Project / Worker name: `beautica-site` (must equal `name` in `wrangler.jsonc`)
   - Production branch: `main`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - **Non-production branch builds: ON**, preview command `npx wrangler versions upload`
   - Build variable: `NODE_VERSION` = `24` (the major of `.nvmrc`, which CI uses; `tests/node-parity.test.mjs` fails when they differ; `engines.node` in `package.json` must admit it)
3. Open `beautica-site.<account-subdomain>.workers.dev`: the placeholder renders, and an unknown path shows the custom 404 with HTTP 404.
   Push `dev`: the Previews tab / PR comment shows `dev-beautica-site.<account-subdomain>.workers.dev`.
4. Old Pages project `beautica` -> Custom domains -> remove `beautica.app` (and `www` if present). This deletes its apex CNAME.
5. Worker `beautica-site` -> Settings -> Domains & Routes -> Add -> Custom Domain `beautica.app`, then `www.beautica.app`.
   Wait for "Active" (certificate issued). Downtime is about 1-2 minutes. Do **not** edit MX / TXT / email-routing records.
6. Rules -> Redirect Rules -> template "Redirect from WWW to root": 301, preserve path + query.
   Check: `http://beautica.app` and `https://www.beautica.app/x` both 301 to `https://beautica.app/...`; `https://beautica.app/x/` 301s to `/x`.
7. Re-run step 1: the output must be identical. Send test mails to `support@`, `privacy@`, `admin@beautica.app`; all three must arrive.
8. Delete the old Pages project `beautica` only after steps 3-7 pass.
9. GitHub: the repo is public; the rulesets `protect dev` and `Protect main` are active and require the checks `CI Gate`, `Scan for secrets` and `Promotion source (<base>)`. Direct pushes to `dev` / `main` are blocked. Also enable secret scanning + push protection (Settings -> Code security); gitleaks stays as the second layer.

Local proof of the deploy config: `npm run build && npx wrangler deploy --dry-run` (uses the config the adapter writes to `dist/client/wrangler.json`
via `.wrangler/deploy/config.json`; `.assetsignore` keeps it out of the public assets).

## Rollback

Production = Cloudflare Workers Builds on a push to `main`; every deploy is a kept Worker version.
- Dashboard: Workers & Pages -> `beautica-site` -> Deployments -> pick the last good version -> Rollback.
- CLI: `npx wrangler rollback [version-id]` (needs `CLOUDFLARE_API_TOKEN` with Workers Scripts edit; list with `npx wrangler deployments list`).
- Then fix forward on `dev` -> release PR. A rollback does not touch git: the next push to `main` deploys again.

`.github/workflows/post-deploy-smoke.yml` checks the live site with bash and curl only (`scripts/ci/smoke.sh`, reading only):
- the site: `/`, `/privacy` -> 200, an unknown path -> 404, `www` -> 301 to the apex, the security headers on `/` (CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy);
- booking: an unknown `/book/<x>` -> 404 with `data-api="https://api.beautica.app"` and `data-site-key` equal to the `SITE_KEY` line of the script (change the key in the Cloudflare dashboard -> change that line); `/c/<made-up>` -> 200, prod API in `data-api` and CSP, `no-store`; `/r/<made-up>` -> 404;
- `assetlinks.json`: 200, no redirect, JSON, the fingerprints of the repository's file;
- API and photo host: `/api/v1/app/config` -> 200, the CORS preflight of the OTP call, the category list and its first icon on `https://media.beautica.app`. These failures say "not the website": a rollback would not help.

Only failed checks are asked again, 10 s per call, 7 minutes in all. No page of a master or salon is opened.
It runs after every push to `main` (it waits for the Cloudflare build of that commit, then retries), daily, and by hand. It is not a PR check. **A red smoke run = the deploy failed, the live site or the API is broken: look at the run log; its last lines say whether to consider a rollback.**
Smoke 403 on first run = bot protection: add a Cloudflare WAF custom rule, action Skip (Bot Fight / managed challenge) when `http.request.headers["x-beautica-smoke"][0] eq "<token>"`; store the same token as repo secret `SMOKE_BYPASS_TOKEN`. The smoke sends it as `X-Beautica-Smoke` on every request to `https://beautica.app` and `www` only, never to another origin, the API or the photo host (omitted when the secret is empty) and reports a 403/503 with `cf-mitigated: challenge` as "blocked by Cloudflare bot protection", not as an outage; a 403 without that header stays an ordinary failure.

## Owner checklist: search engines (manual, DNS TXT only)

1. Google Search Console -> Add property -> **Domain** `beautica.app` -> copy the TXT record.
2. Bing Webmaster Tools -> Add site -> verify by DNS (CNAME/TXT as offered; prefer TXT) or import from GSC.
3. Add each TXT record in Cloudflare DNS (TXT only; no other record changes). Click Verify in both consoles.
4. Do **not** submit the sitemap yet (done at launch gate G1).

## CI note

Token parity checks out `Denys-Zvarych/beautica-mobile` (branch `dev`, `lib/core/theme` only). That works while the mobile repo is public.
When it goes private the checkout step fails softly and CI prints a warning (parity is then not verified in CI; run the check locally).
A self-hosted runner needs actions/runner >= 2.327.1 (Node 24 runtime for upload-artifact v7 / gitleaks-action v3) and linux x86_64.

## Admin (`/admin*`, phase 039): owner setup per environment

Private operator area. Cloudflare Access at the edge plus a Worker-side Access-JWT check (anything else: 404). The Worker calls only
`/api/v1/internal/catalog/**` with the catalog-scoped key (secret, never sent to the browser). Missing value = `/admin` disabled (404).
The check is IdP-independent (Google, one-time PIN...): only the signed claims (`aud`, `iss`, `exp`, `email`) count.

| | Prod (`https://beautica.app`) | Staging (`https://dev-beautica-site.beautica-ua.workers.dev`) |
|---|---|---|
| Access app (Zero Trust > Access > Applications > Self-hosted) | domain `beautica.app`, path `admin` (also `admin/*`), policy Allow: email = owner, session 24 h | domain `dev-beautica-site.beautica-ua.workers.dev`, path `admin`, same policy; own AUD. Access also covers at least one path outside `/admin`, see below |
| `CF_ACCESS_TEAM_DOMAIN` (var) | `beautica.cloudflareaccess.com` (in `wrangler.jsonc` `vars`) | same (in `previews.vars`) |
| `CF_ACCESS_AUD` (var) | prod app's Application Audience (AUD) tag | staging app's AUD tag (differs) |
| `ADMIN_EMAILS` (var) | owner email(s), comma-separated | same |
| `INTERNAL_CATALOG_KEY` (secret) | = backend prod `INTERNAL_CATALOG_KEY` | = backend staging `INTERNAL_CATALOG_KEY` |
| `API_ORIGIN` (var, exists) | `https://api.beautica.app` | staging Railway API (already in `previews.vars`) |

Vars/secrets go in the dashboard (Workers > beautica-site > Settings > Variables and Secrets; staging = the preview environment) or
`wrangler secret put INTERNAL_CATALOG_KEY`; `keep_vars` keeps them across deploys. This setup adds no Access app for other preview URLs; without a valid Access token `/admin` returns 404 there.

Staging, seen 2026-12-30: a request without cookies to `/book-steps/salon` was redirected to the `beautica.cloudflareaccess.com` login, so
Access covers at least that path outside `/admin`. Whether it covers the whole host was not checked in the dashboard. Production
`/book-steps/salon` answers 200 without a login. A browser `fetch` to this site's own origin must therefore not use `credentials: "omit"`.

Render the authenticated shell (test-only harness, no bypass in `src/`; it serves a throwaway JWKS to a temp copy of `dist/`):

```bash
npm run build
node scripts/render-admin.mjs --out /tmp/admin.html            # HTML of /admin as the owner (exit 0 on 200); then html-validate / axe on the file
node scripts/render-admin.mjs --serve 4399                     # http://127.0.0.1:4399/admin for screenshots at 360/768/1280 and axe (Ctrl-C to stop)
```

Checks on `/admin` (all through the harness; `npm run build` first):

```bash
npm run check:admin                                   # harness + check-responsive --base + check-axe + Lighthouse (scripts/lighthouserc-admin.json); wired into the CI `lighthouse` job
node scripts/render-admin.mjs --serve 4399            # in one shell, then in another:
node scripts/check-responsive.mjs --base http://127.0.0.1:4399 --routes /admin
node scripts/check-axe.mjs http://127.0.0.1:4399/admin   # Playwright + axe-core (any URL; replaces @axe-core/cli, whose chromedriver does not run here)
```

`/admin` uses the small Latin font subsets of the legal pages (~83 KB of fonts instead of ~109 KB). `INTERNAL_CATALOG_KEY` must be >= 32 characters and `API_ORIGIN` must be a valid https origin (no prod fallback), else `/admin` is disabled (404).
