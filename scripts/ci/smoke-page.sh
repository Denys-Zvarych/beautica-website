# shellcheck shell=bash
# Sourced by scripts/ci/smoke.sh (phase 106 D3) and by tests/booking-pages.test.mjs, which runs it on the unknown link of our real Worker.
# Bash 3.2-safe, sets no shell options, no network. Equality only: no rule of its own about what a key may look like.

# Live text before it reaches a public CI log: no control characters (a bare CR starts a new log line), no `::` or `##[` (workflow commands), capped.
smoke_clean() { # <text>
  printf '%s' "$1" | LC_ALL=C tr -d '\000-\037\177' | LC_ALL=C sed -e 's/:\{2,\}/:/g' -e 's/##\[/# [/g' | LC_ALL=C cut -c1-300
}

# smoke_page_check <saved html> <expected API address> <expected bot check key>
# Prints one line per problem; returns 1 when there is one.
smoke_page_check() {
  local main attr want got shown bad=0
  main="$(grep -oE '<main[^>]*>' "$1" 2>/dev/null | sed -n '1p')"
  for attr in data-api data-site-key; do
    want="$2"
    [ "$attr" = data-site-key ] && want="$3"
    case "$main" in
      *" $attr=\""*) ;;
      *) echo "$attr is missing"; bad=1; continue ;;
    esac
    got="${main#* "$attr"=\"}"
    got="${got%%\"*}"
    [ "$got" = "$want" ] && continue
    # Never the whole live value: a secret pasted into the dashboard by mistake must not reach the public log.
    shown=$((${#got} / 2))
    [ "$shown" -le 8 ] || shown=8
    echo "$attr is '$(smoke_clean "${got:0:$shown}")...' (${#got} characters), expected '$want'"
    bad=1
  done
  return "$bad"
}
