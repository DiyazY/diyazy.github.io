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
expect_products_fail "book link to a missing card" 'html.sub!(%q(href="/books.html#hospital-organizer"), %q(href="/books.html#nope"))' "hospital-organizer link /books.html#nope has no matching card on books.html"
expect_products_fail "book link without anchor" 'html.sub!(%q(href="/books.html#hospital-organizer"), %q(href="/books.html#"))' "hospital-organizer link /books.html# is neither https nor a /books.html card"
expect_products_fail "book cover file missing" "rm:assets/images/books/hospital-organizer-en-us.webp" "hospital-organizer logo assets/images/books/hospital-organizer-en-us.webp missing"
expect_products_fail "book cover src empty" 'html.sub!(%q(src="/assets/images/books/hospital-organizer-en-us.webp"), %q(src="/assets/images/books/"))' "hospital-organizer has no logo"

# expect_books_fail <name> <file in the site> <ruby snippet editing `s`, or "rm:<path>"> <message>
# Breaks books.html or llms.txt in a copy of the site, then expects
# "FAIL  books.html invalid: ...<message>...". check-build joins every books
# problem into that one line, so the message only has to appear in it.
expect_books_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  case "$3" in
    rm:*) rm -f "$work/site/${3#rm:}" ;;
    *) ruby -e 'f = ARGV[0]; s = File.read(f, encoding: "UTF-8"); '"$3"' or abort "fixture edit matched nothing"; File.write(f, s)' "$work/site/$2" \
         || { printf '  FAIL  %s: fixture edit matched nothing\n' "$1"; fails=$((fails + 1)); return; } ;;
  esac
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL  books.html invalid:' "$work/out" | grep -qF -- "$4"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$4"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against a broken books page"
expect_books_fail "storeless buy link" books.html 's.sub!(%q(href="https://www.amazon.de/), %q(href="https://www.amazon./))' "bad buy link(s): https://www.amazon./s?k="
expect_books_fail "unknown store" books.html 's.sub!(%q(href="https://www.amazon.de/), %q(href="https://www.amazon.fi/))' "bad buy link(s): https://www.amazon.fi/s?k="
expect_books_fail "empty buy href" books.html 's.sub!(/(data-book-buy[^>]*?href=")[^"]*/m) { $1 }' "bad buy link(s): (empty href)"
expect_books_fail "search without title" books.html 's.sub!(%r{(href="https://www\.amazon\.de/s\?k=)[^+"]+}) { $1 }' "bad buy link(s): https://www.amazon.de/s?k=+"
expect_books_fail "author link off Amazon" books.html 's.gsub!(%q(href="https://www.amazon.com/stores/), %q(href="https://example.com/stores/))' "bad buy link(s): https://example.com/stores/"
expect_books_fail "bad chip target" books.html 's.sub!(%q(data-url="https://www.amazon.de/), %q(data-url="https://www.amazon.xx/))' "bad buy link(s): https://www.amazon.xx/"
expect_books_fail "no buy links" books.html 's.gsub!(/data-book-buy|data-author-store/, "data-x")' "no buy links found"
expect_books_fail "broken JSON-LD" books.html 's.sub!(%q("@type": "ItemList",), %q("@type": "ItemList"))' "invalid block:"
expect_books_fail "no ItemList" books.html 's.sub!(%q("@type": "ItemList"), %q("@type": "Thing"))' "no ItemList block"
expect_books_fail "empty ItemList" books.html 's.sub!(%r{("itemListElement": \[).*(\]\s*\}\s*</script>)}m) { "#{$1}#{$2}" }' "ItemList is empty"
expect_books_fail "edition without name" books.html 's.sub!(%q("name": "Var finns allt?"), %q("name": ""))' "a JSON-LD edition of If I'm in Hospital Tomorrow has no name"
expect_books_fail "edition without country" books.html 's.sub!(%q(data-country="GB"), %q(data-country=""))' "edition chip UK has no country code"
expect_books_fail "edition country UK, not GB" books.html 's.sub!(%q(data-country="GB"), %q(data-country="UK"))' "edition chip UK has no country code"
expect_books_fail "price not a number" books.html 's.sub!(%q("price": "16.99"), %q("price": "16,99 kr"))' "is not a number"
expect_books_fail "currency not ISO" books.html 's.sub!(%q("priceCurrency": "EUR"), %q("priceCurrency": "€"))' "is not ISO 4217"
expect_books_fail "edition cover missing" books.html "rm:assets/images/books/hospital-organizer-fi-fi.webp" "cover assets/images/books/hospital-organizer-fi-fi.webp missing"
expect_books_fail "empty cover path" books.html 's.sub!(%q(data-cover="/assets/images/books/hospital-organizer-sv-fi.webp"), %q(data-cover="/assets/images/books/"))' "empty cover path assets/images/books/"
expect_books_fail "card missing" books.html 's.sub!(%q(id="sketchbook"), %q(id="gone"))' "sketchbook card rendered 0 time(s) on books.html"
expect_books_fail "book missing from llms.txt" llms.txt 's.sub!(/^- Sketchbook:.*\n/, "")' '"Sketchbook" missing from llms.txt'
expect_books_fail "llms.txt without Books" llms.txt 's.sub!(/^## Books$/, "## Bookz")' "llms.txt missing ## Books"

# expect_feed_fail <name> <ruby snippet editing `s`> <message>
# Breaks feed.xml in a copy of the site, then expects
# "FAIL  feed.xml invalid: <message>".
expect_feed_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  ruby -e 'f = ARGV[0]; s = File.read(f, encoding: "UTF-8"); '"$2"' or abort; File.write(f, s)' "$work/site/feed.xml" \
    || { printf '  FAIL  %s: fixture edit matched nothing\n' "$1"; fails=$((fails + 1)); return; }
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL' "$work/out" | grep -qF -- "feed.xml invalid: $3"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against a broken feed"
# Injected into the first item rather than edited out of a real post, so the
# fixtures keep working when today's posts leave the 20-item feed.
expect_feed_fail "root-relative src" 's.sub!("<content:encoded><![CDATA[") { |m| m + %q(<img src="/assets/x.png">) }' 'root-relative or doubled URL(s): src="/assets/x.png"'
expect_feed_fail "root-relative href" 's.sub!("<content:encoded><![CDATA[") { |m| m + %q(<a href="/x/">x</a>) }' 'root-relative or doubled URL(s): href="/x/"'
expect_feed_fail "doubled host" 's.sub!("<content:encoded><![CDATA[") { |m| m + %q(<a href="https://diyaz.devhttps://diyaz.dev/x/">x</a>) }' 'root-relative or doubled URL(s): href="https://diyaz.devhttps://'
expect_feed_fail "not well-formed" 's.sub!("</channel>", "")' "not well-formed"

# expect_search_fail <name> <search.json content> <message>
expect_search_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  printf '%s' "$2" > "$work/site/search.json"
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL' "$work/out" | grep -qF -- "search.json invalid: $3"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against a broken search index"
expect_search_fail "not JSON" '[{"title": "A",}]' "not JSON"
expect_search_fail "entity left in content" '[{"title":"A","url":"/a.html","content":"Tom &amp; Jerry"}]' "entry 0 holds HTML entity &amp;"
expect_search_fail "missing content" '[{"title":"A","url":"/a.html","content":""}]' "entry 0 missing content"

# expect_icons_fail <name> <file in the site> <ruby snippet editing `s`> <message>
# Breaks a page's icon links or the manifest in a copy of the site, then
# expects "FAIL  icons invalid: ...<message>..." (problems are joined).
expect_icons_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  ruby -e 'f = ARGV[0]; s = File.read(f, encoding: "UTF-8"); '"$3"' or abort; File.write(f, s)' "$work/site/$2" \
    || { printf '  FAIL  %s: fixture edit matched nothing\n' "$1"; fails=$((fails + 1)); return; }
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -F 'FAIL  icons invalid:' "$work/out" | grep -qF -- "$4"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$4"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against broken icons and manifest"
# The first three are the paths and names the site shipped with before the fix.
expect_icons_fail "apple-touch-icon at the root" index.html 's.sub!(%q(href="/assets/apple-touch-icon.png"), %q(href="/apple-touch-icon.png"))' "apple-touch-icon /apple-touch-icon.png missing"
expect_icons_fail "manifest icon at the root" assets/site.webmanifest 's.sub!(%q("/assets/android-chrome-192x192.png"), %q("/android-chrome-192x192.png"))' "/assets/site.webmanifest icon /android-chrome-192x192.png missing"
expect_icons_fail "manifest without a name" assets/site.webmanifest 's.sub!(%q("name":"diyaz"), %q("name":""))' "/assets/site.webmanifest has no name"
expect_icons_fail "favicon missing" assets/favicon-32x32.png 's.replace("")' "icon /assets/favicon-32x32.png missing"
expect_icons_fail "manifest not JSON" assets/site.webmanifest 's.sub!("{", "")' "/assets/site.webmanifest is not JSON"

# expect_toc_fail <name> <ruby snippet editing `s`, the first post with a TOC> <message>
# Breaks that post's TOC in a copy of the site, then expects the TOC FAIL line
# with "<message>" in the details printed under it.
expect_toc_fail() {
  rm -rf "$work/site" && cp -R "$SITE" "$work/site"
  local post
  post="$(grep -rlF 'class="toc-list"' "$work/site"/2* 2>/dev/null | sort | head -1)"
  [ -n "$post" ] || { printf '  FAIL  %s: no post with a TOC in the build\n' "$1"; fails=$((fails + 1)); return; }
  ruby -e 'f = ARGV[0]; s = File.read(f, encoding: "UTF-8"); '"$2"' or abort; File.write(f, s)' "$post" \
    || { printf '  FAIL  %s: fixture edit matched nothing\n' "$1"; fails=$((fails + 1)); return; }
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  %s: check-build.sh passed\n' "$1"; fails=$((fails + 1))
  elif grep -qF 'FAIL  post(s) with a TOC entry' "$work/out" && grep -qF -- "$3" "$work/out"; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected "%s" in:\n' "$1" "$3"; grep -A3 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
}

echo
echo "Testing check-build.sh against a broken table of contents"
# (?!</ol>) keeps both patterns inside the TOC, never a link in the post body.
toc_a='%r{(<ol class="toc-list"(?:(?!</ol>).)*?<a href="#)([^"]*)(">)([^<]*)(</a>)}m'
# The old include kept only the text after the heading's last inline tag.
# Edits the first entry of two or more words, so the cut changes its text.
toc_words='%r{(<ol class="toc-list"(?:(?!</ol>).)*?<a href="#)([^"]*)(">)([^<]*\S\s+\S[^<]*)(</a>)}m'
expect_toc_fail "entry cut short" "s.sub!($toc_words) { \$1 + \$2 + \$3 + \$4.split.last + \$5 }" 'but h2 #'
expect_toc_fail "empty entry" "s.sub!($toc_a) { \$1 + \$2 + \$3 + \$5 }" 'empty entry for #'
expect_toc_fail "entry links nowhere" "s.sub!($toc_a) { \$1 + %q(nope) + \$3 + \$4 + \$5 }" 'links to #nope, no h2 has that id'
expect_toc_fail "entry without a # link" "s.sub!($toc_a) { \$1.chomp(%q(#)) + %q(/blog.html) + \$3 + \$4 + \$5 }" 'has no #heading link'

echo
echo "Testing check-build.sh against published repo-only folders"
for d in e2e workers docs; do
  rm -rf "$work/site" && cp -R "$SITE" "$work/site" && mkdir "$work/site/$d"
  if env -u CHECK_ALLOW_FUTURE "$REPO/.github/scripts/check-build.sh" "$work/site" > "$work/out" 2>&1; then
    printf '  FAIL  published %s/: check-build.sh passed\n' "$d"; fails=$((fails + 1))
  elif grep -qF "FAIL  $d/ was published" "$work/out"; then
    printf '  ok    published %s/\n' "$d"
  else
    printf '  FAIL  published %s/: not reported in:\n' "$d"; grep 'FAIL' "$work/out" | sed 's/^/          /'
    fails=$((fails + 1))
  fi
done

echo
if [ "$fails" -gt 0 ]; then
  echo "$fails fixture(s) not caught"
  exit 1
fi
echo "all fixtures caught"
