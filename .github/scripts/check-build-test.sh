#!/usr/bin/env bash
#
# Feeds check-build.sh deliberately bad inputs and asserts it fails with the
# right message, so a check that quietly stopped failing gets noticed. Runs
# against a copy of a real build; the site itself is never modified.
#
# Usage: ./.github/scripts/check-build-test.sh [site_dir]

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE="${1:-$REPO/_site}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fails=0
# expect_fail <name> <posts.json content> <abort message check-build must report>
# Matches only check-build's own "FAIL  posts.json invalid: <message>" line, so
# text echoed inside a Ruby error dump can't count as a catch.
expect_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  printf '%s' "$2" > "$work/site/posts.json"
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL' "$work/out" | grep -qF -- "posts.json invalid: $3"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

entry() { # entry <url> <date> [title]
  printf '{"url":"%s","path":"/a.html","title":"%s","description":"d","date":"%s"}' "$1" "${3-A}" "$2"
}
ok_date='2020-01-01T00:00:00+00:00'

echo "Testing check-build.sh against bad posts.json fixtures"
expect_fail "future-dated entry" "[$(entry https://diyaz.dev/a.html 2099-01-01T00:00:00+00:00)]" "entry 0 is future-dated"
expect_fail "unreadable date" "[$(entry https://diyaz.dev/a.html soon)]" "entry 0 date not ISO 8601"
expect_fail "url off-site" "[$(entry https://example.com/a.html "$ok_date")]" "entry 0 url not on https://diyaz.dev/"
expect_fail "missing title" "[$(entry https://diyaz.dev/a.html "$ok_date" '')]" "entry 0 missing title"
expect_fail "not an array" '{}' "not an array"
expect_fail "empty list" '[]' "empty"
eleven="$(for i in 1 2 3 4 5 6 7 8 9 10 11; do entry https://diyaz.dev/a.html "$ok_date"; [ "$i" -lt 11 ] && printf ,; done)"
expect_fail "more than 10 entries" "[$eleven]" "11 entries (max 10)"

# expect_homelab_fail <name> <devices JSON array> <message check-build must report>
# Swaps the data block embedded in homelab.html, then expects
# "FAIL  homelab data invalid: <message>".
expect_homelab_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  ruby -e '
    f, json = ARGV
    html = File.read(f)
    html.sub!(%r{(<script type="application/json" id="homelab-data">).*?(</script>)}m) { "#{$1}{\"devices\":#{json}}#{$2}" } or abort "no data block"
    File.write(f, html)
  ' "$work/site/homelab.html" "$2"
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL' "$work/out" | grep -qF -- "homelab data invalid: $3"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

dev() { # dev <id> <tier> [uplink]
  printf '{"id":"%s","tier":"%s","kind":"nuc"%s}' "$1" "$2" "${3:+,\"uplink\":\"$3\"}"
}

echo
echo "Testing check-build.sh against bad homelab data"
expect_homelab_fail "duplicate id" "[$(dev a servers internet),$(dev a servers internet)]" "duplicate id a"
expect_homelab_fail "unknown uplink" "[$(dev a servers nope)]" "a uplink nope not found"
expect_homelab_fail "uplink cycle" "[$(dev a servers b),$(dev b servers a)]" "uplink cycle at a"
expect_homelab_fail "unknown tier" "[$(dev a attic internet)]" "a has unknown tier attic"

# Each of these must trip the leak guard on homelab.html.
for leak in 10.10.0.11 100.101.102.103 192.168.100.1 172.20.0.5 nuc-1.lab Tailscale; do
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  printf '<p>%s</p>' "$leak" >> "$work/site/homelab.html"
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  leak "%s" on homelab.html: check-build.sh passed\n' "$leak"; fails=$((fails + 1))
  elif grep -qF 'FAIL  homelab.html leaks private network details' "$work/out"; then
    printf '  ok    leak "%s" on homelab.html\n' "$leak"
  else
    printf '  FAIL  leak "%s" on homelab.html: expected the leak message\n' "$leak"; fails=$((fails + 1))
  fi
done

# expect_products_fail <name> <ruby snippet editing `html`, or "rm:<path>"> <message>
# Breaks the home page's product card in a copy of the site, then expects
# "FAIL  home products invalid: <message>".
expect_products_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  case "$2" in
    rm:*) rm -f "$work/site/${2#rm:}" ;;
    *) ruby -e 'f = ARGV[0]; html = File.read(f); '"$2"'; File.write(f, html)' "$work/site/index.html" ;;
  esac
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL' "$work/out" | grep -qF -- "home products invalid: $3"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against a broken home product card"
expect_products_fail "no product slides" 'html.gsub!(/class="product-slide[^"]*"/, %q(class="gone"))' "no product slides"
expect_products_fail "logo file missing" "rm:assets/images/logos/busypipe.svg" "busypipe logo assets/images/logos/busypipe.svg missing"
expect_products_fail "empty tagline" 'html.sub!(%r{(<p class="product-tagline">)[^<]*}, %q(\\1))' "busypipe has no tagline"
expect_products_fail "missing colour" 'html.sub!("--product-bg: #131923;", "--product-bg: ;")' "busypipe colour --product-bg missing"
expect_products_fail "relative link" 'html.sub!(%q(href="https://busypipe.com"), %q(href="/busypipe"))' "busypipe link /busypipe is neither https nor a /books.html card"

echo
if [ "$fails" -gt 0 ]; then
  echo "$fails fixture(s) not caught"
  exit 1
fi
echo "all fixtures caught"
