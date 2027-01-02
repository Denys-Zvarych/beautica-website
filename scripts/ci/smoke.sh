#!/usr/bin/env bash
# Post-deploy smoke check of the live site: bash + curl only (no npm, no browser, no secrets), reading only. Used by .github/workflows/post-deploy-smoke.yml;
# also runnable by hand: scripts/ci/smoke.sh [origin]   (default https://beautica.app)
# Every file this script loads or reads is named "$ROOT/<path>" and must be in the workflow's sparse checkout (tests/ci-workflows.test.mjs).
#
# Env: SMOKE_ATTEMPTS (default 1) and SMOKE_DELAY seconds between attempts (default 15): a check that failed is asked again (only that one) so a
# deploy that is still propagating does not fail the run. SMOKE_DEADLINE seconds (default and maximum 420): after it nothing more is asked and what
# failed is printed. Exit 0 = every check passed.
# SMOKE_BYPASS_TOKEN (optional): sent as `X-Beautica-Smoke: <token>` on every request to https://beautica.app and its
# www host only (never to another origin, the API or the photo host), read by curl from a file (never on its command line) so a
# Cloudflare WAF custom rule can skip bot protection for the smoke (README § Rollback). Omitted when empty; never printed. A 403/503 carrying
# `cf-mitigated: challenge` is reported as bot protection, not as an outage (still a failure: fail closed).
set -uo pipefail
SECONDS=0

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
# shellcheck source=scripts/ci/smoke-page.sh
. "$ROOT/scripts/ci/smoke-page.sh" || { echo "::error::smoke: scripts/ci/smoke-page.sh is missing"; exit 1; }

ORIGIN="${1:-https://beautica.app}"
ORIGIN="${ORIGIN%/}"
APEX_HOST="${ORIGIN#https://}"
API="https://api.beautica.app"
MEDIA="https://media.beautica.app"
# The public bot check (Turnstile) key of the live site, as the page of an unknown booking link shows it in data-site-key (phase 106 D12).
# Whoever changes the key in the Cloudflare dashboard on purpose changes this line too; otherwise the next run is red.
SITE_KEY="0x4AAAAAAFkRp9tmDJ79n0E0" # gitleaks:allow - public site key, it stands in the HTML of every booking page
ATTEMPTS="${SMOKE_ATTEMPTS:-1}"
DELAY="${SMOKE_DELAY:-15}"
DEADLINE="${SMOKE_DEADLINE:-420}"
case "$DEADLINE" in ''|*[!0-9]*) DEADLINE=420 ;; esac
[ "$DEADLINE" -le 420 ] || DEADLINE=420
UA="site-smoke-check/1.0"
RAND="$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n')"
REVIEW_RAND="$(od -An -N10 -tx1 /dev/urandom | tr -d ' \n')"   # 20 characters

# Failures are recorded in files: without a temp dir nothing can fail, so stop.
TMP="$(mktemp -d "${TMPDIR:-/tmp}/smoke.XXXXXX")" && [ -d "$TMP" ] || { echo "::error::smoke: no temp dir"; exit 1; }
trap 'rm -rf "$TMP"' EXIT
LOST=""   # set when a failure could not be written down
AUTH=()
if [ "$ORIGIN" = "https://beautica.app" ] && [ -n "${SMOKE_BYPASS_TOKEN:-}" ]; then
  # A file of mode 600, not an argument: other processes can read a command line.
  (umask 077; printf 'X-Beautica-Smoke: %s\n' "$SMOKE_BYPASS_TOKEN" > "$TMP/auth") || { echo "::error::smoke: no temp dir"; exit 1; }
  AUTH=(-H "@$TMP/auth")
fi
CHALLENGE="$TMP/challenge"   # exists when our site answered a request with cf-mitigated: challenge

# One request, at most 10 s and never past the deadline. Sets CODE (000 = no answer) and LOC; headers in $TMP/h, body in $TMP/b.
# `site` = our Worker (bypass header, bot protection noted); `other` = the API and the photo host (neither).
req() { # <site|other> <url> [curl args]
  local side="$1" url="$2" max=10 left=$((DEADLINE - SECONDS)) out
  shift 2
  [ "$left" -lt "$max" ] && max="$left"
  : > "$TMP/h"; : > "$TMP/b"
  CODE=000; LOC=""
  [ "$max" -ge 1 ] || return 0
  local extra=()
  [ "$side" = site ] && extra=(${AUTH[@]+"${AUTH[@]}"})
  out="$(curl -sS -g --max-filesize 2000000 -o "$TMP/b" -D "$TMP/h" --max-time "$max" -A "$UA" ${extra[@]+"${extra[@]}"} -w '%{http_code} %{redirect_url}' "$@" "$url" 2>/dev/null)" || out="000 "
  CODE="${out%% *}"
  LOC="${out#* }"
  if [ "$side" = site ]; then
    # A Cloudflare challenge: 403/503 AND the cf-mitigated header (a 403 without it stays an ordinary failure).
    case "$CODE" in 403|503) grep -qiE '^cf-mitigated:[[:space:]]*challenge' "$TMP/h" && : > "$CHALLENGE" ;; esac
  fi
  return 0
}

hdr() { tr -d '\r' < "$TMP/h" | grep -i "^$1:" | sed -n '1p' | cut -d: -f2- | sed 's/^[[:space:]]*//'; }

# A failure of the running check. Side: site = consider a rollback; api = not the website; dep = a Worker page that needs the API for its answer.
fail() { echo "$1|$(smoke_clean "$2")" >> "$CUR" || LOST=1; }

expect_status() { # <want> <label> <side> <url of our site>
  req site "$4"
  [ "$CODE" = "$1" ] || fail "$3" "$2: expected $1, got $CODE"
}

check_root() { expect_status 200 "GET /" site "$ORIGIN/"; }
check_privacy() { expect_status 200 "GET /privacy" site "$ORIGIN/privacy"; }
# Unknown path: the static 404 page.
check_unknown() { expect_status 404 "GET /<unknown>" site "$ORIGIN/smoke-$RAND"; }

squash() { tr -d ' \t\r\n' < "$1"; }

# The whole file, not only the fingerprints: another package name or relation opens no app link either.
check_assetlinks() {
  local mine=""
  [ -f "$ROOT/public/.well-known/assetlinks.json" ] && mine="$(squash "$ROOT/public/.well-known/assetlinks.json")"
  [ -n "$mine" ] || fail site "assetlinks.json: the repository's file is missing or empty, nothing to compare with"
  req site "$ORIGIN/.well-known/assetlinks.json"
  [ "$CODE" = 200 ] || { fail site "GET /.well-known/assetlinks.json: expected 200, got $CODE"; return; }
  case "$(hdr content-type)" in application/json*) ;; *) fail site "assetlinks.json is not served as JSON" ;; esac
  [ "$(squash "$TMP/b")" = "$mine" ] || fail site "assetlinks.json: the live file differs from the repository's"
}

# The page of an unknown link says with which settings the site runs (D1, D3). 503 = the Worker got no answer from the API.
check_book() {
  req site "$ORIGIN/book/smoke-$RAND"
  [ "$CODE" = 404 ] || fail "$([ "$CODE" = 503 ] && echo dep || echo site)" "GET /book/<unknown> (Worker): expected 404, got $CODE"
  case "$CODE" in 404|503) ;; *) return ;; esac
  local line out
  out="$(smoke_page_check "$TMP/b" "$API" "$SITE_KEY")" && return
  while IFS= read -r line; do fail site "booking page: $line"; done <<<"$out"
}

check_www() {
  req site "https://www.$APEX_HOST/privacy"
  [ "$CODE $LOC" = "301 https://$APEX_HOST/privacy" ] || fail site "www redirect: expected '301 https://$APEX_HOST/privacy', got '$CODE $LOC'"
}

# Security headers on / (public/_headers == src/lib securityHeaders; the exact values are pinned by tests/static-build.test.mjs).
check_headers() {
  req site "$ORIGIN/"
  local hdrs; hdrs="$(tr -d '\r' < "$TMP/h")"
  # Here-strings, never `printf | grep -q`: grep -q exits at the first match, printf can then get SIGPIPE and pipefail turns a match into a failure.
  local h
  for h in "content-security-policy: default-src 'self'" "strict-transport-security: max-age=" "x-content-type-options: nosniff" "referrer-policy:" "permissions-policy:"; do
    grep -qiF "$h" <<<"$hdrs" || fail site "header missing on /: $h"
  done
  local csp; csp="$(grep -i '^content-security-policy:' <<<"$hdrs")"
  grep -qF "frame-ancestors 'none'" <<<"$csp" || fail site "CSP on / lacks frame-ancestors 'none'"
}

# Cancel page of the SMS link, with a made-up code: the Worker makes no call to the backend for it.
check_cancel() {
  req site "$ORIGIN/c/AAAAAAAAAAAAAAAA"
  [ "$CODE" = 200 ] || { fail site "GET /c/<made-up>: expected 200, got $CODE"; return; }
  grep -qF "data-api=\"$API\"" "$TMP/b" || fail site "cancel page: data-api is not $API"
  local csp; csp="$(hdr content-security-policy)"
  case "$csp;" in *"connect-src 'self' $API;"*) ;; *) fail site "cancel page: CSP connect-src does not name $API" ;; esac
  case "$(hdr cache-control)" in *no-store*) ;; *) fail site "cancel page: not no-store" ;; esac
}

# Review link: one read at the backend.
check_review() {
  req site "$ORIGIN/r/$REVIEW_RAND"
  [ "$CODE" = 404 ] || fail "$([ "$CODE" = 503 ] && echo dep || echo site)" "GET /r/<made-up>: expected 404, got $CODE"
}

check_apiconfig() {
  req other "$API/api/v1/app/config"
  [ "$CODE" = 200 ] || fail api "GET $API/api/v1/app/config: expected 200, got $CODE"
}

in_list() { # <word> <comma separated list>
  local l; l=",$(printf '%s' "$2" | tr -d ' \t' | tr '[:upper:]' '[:lower:]'),"
  case "$l" in *",$1,"*) return 0 ;; esac
  return 1
}

# Without this answer no guest can book, cancel or review in a browser, while everything else is green.
check_preflight() {
  req other "$API/api/v1/book/otp/send" -X OPTIONS -H "Origin: $ORIGIN" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: authorization,content-type"
  case "$CODE" in 200|204) ;; *) fail api "CORS preflight: expected 200, got $CODE"; return ;; esac
  [ "$(grep -ci '^access-control-allow-origin:' "$TMP/h")" = 1 ] && [ "$(hdr access-control-allow-origin)" = "$ORIGIN" ] || fail api "CORS preflight: the API does not allow the origin $ORIGIN"
  in_list post "$(hdr access-control-allow-methods)" || fail api "CORS preflight: POST is not allowed"
  local allowed h; allowed="$(hdr access-control-allow-headers)"
  for h in authorization content-type; do
    in_list "$h" "$allowed" || fail api "CORS preflight: header $h is not allowed"
  done
}

# The API reads its data and the photo host works. An icon address is asked only when it is on our photo host.
check_categories() {
  req other "$API/api/v1/service-categories/approved"
  [ "$CODE" = 200 ] || { fail api "GET $API/api/v1/service-categories/approved: expected 200, got $CODE"; return; }
  grep -qE '"data"[[:space:]]*:[[:space:]]*\[' "$TMP/b" || { fail api "service categories: the answer has no data list"; return; }
  local icon; icon="$(grep -oE '"iconUrl"[[:space:]]*:[[:space:]]*"[^"]+"' "$TMP/b" | sed -n '1s/.*:[[:space:]]*"\(.*\)"$/\1/p')"
  [ -n "$icon" ] || { echo "no icon, photo host not checked"; return; }
  case "$icon" in "$MEDIA/"*) ;; *) fail api "category icon is not on $MEDIA: $icon"; return ;; esac
  req other "$icon"
  [ "$CODE" = 200 ] || { fail api "category icon: expected 200, got $CODE"; return; }
  case "$(hdr content-type)" in image/*) ;; *) fail api "category icon is not an image" ;; esac
}

n=1
pending="root privacy assetlinks book unknown www headers cancel review apiconfig preflight categories"
while :; do
  rm -f "$CHALLENGE"
  still=""
  for c in $pending; do
    CUR="$TMP/f.$c"
    if [ $((DEADLINE - SECONDS)) -lt 1 ]; then
      # Out of time: an earlier failure stays as it was; a check that was never asked is a failure too.
      [ -s "$CUR" ] || case "$c" in apiconfig|preflight|categories) fail api "$c: not asked, out of time" ;; *) fail site "$c: not asked, out of time" ;; esac
    else
      : > "$CUR"
      "check_$c"
    fi
    [ -s "$CUR" ] && still="$still $c"
  done
  pending="${still# }"
  if [ -z "$pending" ]; then
    # Green only when a failure could have been written down and read back.
    mark=""
    echo ok > "$TMP/ok" && read -r mark < "$TMP/ok"
    [ -z "$LOST" ] && [ "$mark" = ok ] || { echo "::error::smoke: the temp dir is not writable, a failure could be lost"; exit 1; }
    echo "checked: bot check key $SITE_KEY, API address $API"
    echo "smoke OK ($ORIGIN, attempt $n/$ATTEMPTS)"
    exit 0
  fi
  echo "attempt $n/$ATTEMPTS failed:"
  for c in $pending; do while IFS='|' read -r side msg; do echo "  - $msg"; done < "$TMP/f.$c"; done
  [ "$n" -ge "$ATTEMPTS" ] && break
  left=$((DEADLINE - SECONDS))
  [ "$left" -ge 1 ] || { echo "out of time after ${DEADLINE}s: nothing more is asked"; break; }
  sleep "$([ "$DELAY" -lt "$left" ] && echo "$DELAY" || echo "$left")"
  n=$((n + 1))
done

site_bad=""; api_bad=""
for c in $pending; do
  while IFS='|' read -r side msg; do
    echo "::error::smoke: ${msg//\%/%25}"
    # A 503 of a Worker page is the API's fault when the API itself fails too.
    if [ "$side" = dep ]; then
      side=site
      [ -s "$TMP/f.apiconfig" ] && side=api
    fi
    if [ "$side" = api ]; then api_bad=1; else site_bad=1; fi
  done < "$TMP/f.$c"
done
if [ -e "$CHALLENGE" ]; then
  echo "::error::smoke blocked by Cloudflare bot protection (cf-mitigated: challenge), not a site outage; see README § Rollback"
elif [ -n "$site_bad" ]; then
  echo "::error::smoke FAILED on $ORIGIN: consider a rollback (README § Rollback)"
fi
[ -z "$api_bad" ] || echo "::error::smoke FAILED: not the website: look at the API / Cloudflare (a rollback would not help)"
exit 1
