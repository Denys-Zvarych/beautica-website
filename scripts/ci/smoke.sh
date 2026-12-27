#!/usr/bin/env bash
# Post-deploy smoke check of the live site: curl only (no npm, no browser, no secrets). Used by .github/workflows/post-deploy-smoke.yml;
# also runnable by hand: scripts/ci/smoke.sh [origin]   (default https://beautica.app)
#
# Env: SMOKE_ATTEMPTS (default 1) and SMOKE_DELAY seconds between attempts (default 15): the whole list is retried so a deploy that is
# still propagating does not fail the run. Exit 0 = every check passed on one attempt.
# SMOKE_BYPASS_TOKEN (optional): sent as `X-Beautica-Smoke: <token>` on EVERY request so a Cloudflare WAF custom rule can skip bot protection for the smoke
# (README § Rollback). Omitted when empty; never printed. A 403/503 carrying `cf-mitigated: challenge` is reported as bot protection, not as an outage
# (still a failure: fail closed).
set -uo pipefail

ORIGIN="${1:-https://beautica.app}"
ORIGIN="${ORIGIN%/}"
APEX_HOST="${ORIGIN#https://}"
ATTEMPTS="${SMOKE_ATTEMPTS:-1}"
DELAY="${SMOKE_DELAY:-15}"
UA="site-smoke-check/1.0"
RAND="$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"

AUTH=()
[ -n "${SMOKE_BYPASS_TOKEN:-}" ] && AUTH=(-H "X-Beautica-Smoke: ${SMOKE_BYPASS_TOKEN}")
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
CHALLENGE="$TMP/challenge"   # exists when a request was answered with cf-mitigated: challenge

fails=()
fail() { fails+=("$1"); }

# A Cloudflare challenge: 403/503 AND the cf-mitigated header (a 403 without it stays an ordinary failure).
note_challenge() { # <http code> <header file>
  case "$1" in 403|503) grep -qiE '^cf-mitigated:[[:space:]]*challenge' "$2" 2>/dev/null && : > "$CHALLENGE" ;; esac
  return 0
}

status() {
  local hf="$TMP/h" code
  code="$(curl -sS -o /dev/null -D "$hf" --max-time 20 -A "$UA" ${AUTH[@]+"${AUTH[@]}"} -w '%{http_code}' "$@" 2>/dev/null)" || code=000
  note_challenge "$code" "$hf"
  echo "$code"
}

expect_status() { # <want> <label> <url> [curl args]
  local want="$1" label="$2"; shift 2
  local got; got="$(status "$@")"
  [ "$got" = "$want" ] || fail "$label: expected $want, got $got"
}

run_checks() {
  fails=()
  rm -f "$CHALLENGE"
  expect_status 200 "GET /" "$ORIGIN/"
  expect_status 200 "GET /privacy" "$ORIGIN/privacy"
  expect_status 200 "GET /.well-known/assetlinks.json" "$ORIGIN/.well-known/assetlinks.json"
  # SSR link page (assets.run_worker_first in wrangler.jsonc): an unknown slug is a clean 404, never a 5xx.
  expect_status 404 "GET /book/<unknown> (Worker)" "$ORIGIN/book/smoke-$RAND"
  # Unknown path: the static 404 page.
  expect_status 404 "GET /<unknown>" "$ORIGIN/smoke-$RAND"
  # www -> apex: 301, same path.
  local loc
  loc="$(curl -sS -o /dev/null -D "$TMP/w" --max-time 20 -A "$UA" ${AUTH[@]+"${AUTH[@]}"} -w '%{http_code} %{redirect_url}' "https://www.$APEX_HOST/privacy" 2>/dev/null || echo "000 ")"
  note_challenge "${loc%% *}" "$TMP/w"
  [ "$loc" = "301 https://$APEX_HOST/privacy" ] || fail "www redirect: expected '301 https://$APEX_HOST/privacy', got '$loc'"
  # Security headers on / (public/_headers == src/lib securityHeaders; the exact values are pinned by tests/static-build.test.mjs).
  local hdrs; hdrs="$(curl -sS -D - -o /dev/null --max-time 20 -A "$UA" ${AUTH[@]+"${AUTH[@]}"} "$ORIGIN/" 2>/dev/null | tr -d '\r')"
  # Here-strings, never `printf | grep -q`: grep -q exits at the first match, printf can then get SIGPIPE and pipefail turns a match into a failure.
  grep -qiE '^HTTP/[0-9.]+ (403|503)' <<<"$hdrs" && grep -qiE '^cf-mitigated:[[:space:]]*challenge' <<<"$hdrs" && : > "$CHALLENGE"
  local h
  for h in "content-security-policy: default-src 'self'" "strict-transport-security: max-age=" "x-content-type-options: nosniff" "referrer-policy:" "permissions-policy:"; do
    grep -qiF "$h" <<<"$hdrs" || fail "header missing on /: $h"
  done
  local csp; csp="$(grep -i '^content-security-policy:' <<<"$hdrs")"
  grep -qF "frame-ancestors 'none'" <<<"$csp" || fail "CSP on / lacks frame-ancestors 'none'"
  [ "${#fails[@]}" -eq 0 ]
}

n=1
while :; do
  if run_checks; then echo "smoke OK ($ORIGIN, attempt $n/$ATTEMPTS)"; exit 0; fi
  echo "attempt $n/$ATTEMPTS failed:"; printf '  - %s\n' "${fails[@]}"
  [ "$n" -ge "$ATTEMPTS" ] && break
  n=$((n + 1)); sleep "$DELAY"
done
for f in "${fails[@]}"; do echo "::error::smoke: $f"; done
if [ -e "$CHALLENGE" ]; then
  echo "::error::smoke blocked by Cloudflare bot protection (cf-mitigated: challenge), not a site outage; see README § Rollback"
else
  echo "::error::smoke FAILED on $ORIGIN: consider a rollback (README § Rollback)"
fi
exit 1
