#!/usr/bin/env bash
#
# Post-build assertions on _site/. Run after `jekyll build`.
#
# A successful build is not enough on its own: Liquid failures in this repo tend
# to be silent. A bad `{{ }}` renders as empty text, and losing the `layout: null`
# front matter on llms.txt wraps a plain-text file in HTML. Both ship green.
#
# Usage: ./.github/scripts/check-build.sh [site_dir]

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE="${1:-$REPO/_site}"
PROJECTS_DATA="$REPO/_data/projects.yml"
BOOKS_DATA="$REPO/_data/books.yml"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

fails=0
fail() { printf '  FAIL  %s\n' "$1"; fails=$((fails + 1)); }
pass() { printf '  ok    %s\n' "$1"; }

echo "Checking $SITE"

# --- files exist and are non-empty ---------------------------------------
for f in llms.txt projects.html books.html about.html index.html feed.xml search.json; do
  if [ -s "$SITE/$f" ]; then
    pass "$f exists and is non-empty"
  else
    fail "$f missing or empty"
  fi
done

# --- repo-only folders stay out ------------------------------------------
# Jekyll copies any top-level folder _config.yml doesn't exclude. e2e/ would
# ship its tests, and node_modules when installed; workers/ its source.
for d in e2e workers docs; do
  if [ -e "$SITE/$d" ]; then
    fail "$d/ was published (exclude it in _config.yml)"
  else
    pass "$d/ is not in the site"
  fi
done

# --- share images --------------------------------------------------------
# The layout's og:image chain is page.image -> page.background -> og-default.
# A missing default 404s the social preview of every page that has neither,
# and an empty content="" means the chain itself broke.
if [ -s "$SITE/assets/images/og-default.png" ]; then
  pass "og-default.png exists and is non-empty"
else
  fail "og-default.png missing or empty"
fi

if grep -rlE 'property="og:image" content=""' "$SITE" --include='*.html' >"$tmp"; then
  fail "page(s) with an empty og:image:"
  sed 's/^/          /' "$tmp"
else
  pass "no page has an empty og:image"
fi

# Posts synced from Medium carry a cover as `background`; at least one built
# post must surface it as og:image, or the background wiring regressed.
covers=0
for f in "$SITE"/2*/*/*/*.html; do
  [ -f "$f" ] || continue
  if grep -qE 'property="og:image" content="[^"]+"' "$f" \
     && ! grep -qE 'property="og:image" content="[^"]*og-default' "$f"; then
    covers=$((covers + 1))
  fi
done
if [ "$covers" -gt 0 ]; then
  pass "post cover images flow into og:image ($covers post(s))"
else
  fail "no post exposes its cover image as og:image"
fi

# --- no third-party Medium assets in the build ----------------------------
# Post images are self-hosted under assets/images/posts/; a Medium image-CDN
# URL or an RSS stat-tracking pixel in the output means the sync pipeline (or
# a hand edit / an untried CDN host) reintroduced the dependency. Medium
# serves images from subdomains (cdn-images-1.medium.com, miro.medium.com,
# ...), so match any *.medium.com host — but NOT bare medium.com, which is
# legitimate: the "Originally published on Medium" links and the author's
# sameAs profile point there. The stat pixel lives on bare medium.com, so it
# needs its own alternative.
if grep -rlE '[a-z0-9-]+\.medium\.com|medium\.com/_/stat' "$SITE" --include='*.html' --include='*.xml' >"$tmp"; then
  fail "built file(s) reference Medium image CDNs or tracking pixels:"
  sed 's/^/          /' "$tmp"
else
  pass "no Medium image CDNs or tracking pixels in the build"
fi

# --- custom domain wiring -------------------------------------------------
# The site lives at diyaz.dev; GitHub 301s the old *.github.io URLs to it.
# The custom domain itself is set in the repo's Pages settings: with an
# Actions deploy GitHub ignores any CNAME file. The file stays as the in-repo
# record of the domain (and is needed again if Pages ever publishes from a
# branch), so check it is in _site with the right host. No generated URL may
# still point at the old host — a leaked one would canonicalize a page back to
# a redirect.
# Case-sensitive on purpose: the giscus embed's repo slug is DiyazY.github.io.
if [ -s "$SITE/CNAME" ] && [ "$(cat "$SITE/CNAME")" = "diyaz.dev" ]; then
  pass "CNAME is in _site with 'diyaz.dev'"
else
  fail "CNAME missing from _site or has wrong content"
fi

if grep -rlF 'diyazy.github.io' "$SITE" --include='*.html' --include='*.xml' --include='*.txt' --include='*.json' >"$tmp"; then
  fail "built file(s) still reference the old domain:"
  sed 's/^/          /' "$tmp"
else
  pass "no built file references diyazy.github.io"
fi

if [ -f "$SITE/robots.txt" ]; then
  if head -1 "$SITE/robots.txt" | grep -q '^---$'; then
    fail "robots.txt leaks YAML front matter (layout: null lost?)"
  elif grep -q "^Sitemap: https://diyaz.dev/sitemap.xml$" "$SITE/robots.txt"; then
    pass "robots.txt rendered with the live sitemap URL"
  else
    fail "robots.txt sitemap line wrong or missing"
  fi
else
  fail "robots.txt missing from build"
fi

# --- meta attributes are entity-escaped, but not doubly -------------------
# Titles/descriptions flow into content="" attributes. Two failure modes:
#   under-escaped: a raw "& " (would be "&amp; ") means a plain-text value
#     reached the attribute without | escape.
#   over-escaped: "&amp;amp;" means an already-encoded value (the post
#     excerpt, which is kramdown HTML) got | escape applied on top, so
#     snippets show literal entity codes. Guarding both keeps the escape
#     boundary honest — plain text escaped once, excerpt not at all.
if grep -rlE 'content="[^"]*& ' "$SITE" --include='*.html' >"$tmp"; then
  fail "page(s) with an unescaped ampersand in a meta attribute:"
  sed 's/^/          /' "$tmp"
else
  pass "meta attributes carry no raw ampersands"
fi

if grep -rlE 'content="[^"]*&amp;amp;' "$SITE" --include='*.html' >"$tmp"; then
  fail "page(s) with a double-escaped entity in a meta attribute:"
  sed 's/^/          /' "$tmp"
else
  pass "meta attributes carry no double-escaped entities"
fi

# --- no accidental tables in posts ----------------------------------------
# No post uses Markdown tables, but kramdown (GFM) turns a stray "|" — in a
# link's text, an image alt, or a caption — into a shattered <table>, so the
# link/image silently stops rendering. Any <table> in a built post is that
# accident. Scoped to dated post URLs; if a real table is ever wanted, this
# check is the reminder to reconsider.
if find "$SITE" -path "$SITE/2*" -name '*.html' -exec grep -l '<table' {} + >"$tmp" 2>/dev/null && [ -s "$tmp" ]; then
  fail "post(s) contain an unexpected <table> (a stray '|' formed one):"
  sed "s#^$SITE/#          #" "$tmp"
else
  pass "no post contains an accidental table"
fi

# --- TOC entries carry their heading text ---------------------------------
# The TOC (rendered once a post has 2 or more h2 sections) builds each entry
# by string-splitting the heading HTML; a wrong split yields numbered but
# empty links. It shipped that way once, unseen, because no post had triggered
# a TOC before. Any `.toc-list` anchor with blank text is that bug.
# Each entry must also read exactly like the h2 it links to, tags stripped:
# a split that keeps only the text after the last inline tag turned
# "the constraint <em>is</em> the product" into "the product".
# Branch on Ruby's exit status (like the JSON-LD checks below), not on empty
# output — a bare 2>/dev/null + empty-check would pass silently if Ruby ever
# raised (e.g. on a bad byte), the exact fail-green this file exists to catch.
if ruby -e '
    text = ->(s) { s.gsub(/<[^>]*>/, "").gsub(/\s+/, " ").strip }
    bad = []
    Dir.glob(File.join(ARGV[0], "2*", "**", "*.html")).each do |f|
      html = File.read(f, encoding: "UTF-8").scrub
      h2s = {}
      html.scan(%r{<h2\b[^>]*\bid="([^"]*)"[^>]*>(.*?)</h2>}m) { |id, inner| h2s[id] ||= text.(inner) }
      html.scan(%r{<ol class="toc-list".*?</ol>}m).each do |ol|
        ol.scan(%r{<a\b([^>]*)>(.*?)</a>}m) do |attrs, label|
          id = attrs[/href="#([^"]*)"/, 1]
          got = text.(label)
          if id.nil?
            bad << "#{f}: entry \"#{got}\" has no #heading link"
          elsif got.empty?
            bad << "#{f}: empty entry for ##{id}"
          elsif !h2s.key?(id)
            bad << "#{f}: entry \"#{got}\" links to ##{id}, no h2 has that id"
          elsif got != h2s[id]
            bad << "#{f}: entry \"#{got}\" but h2 ##{id} reads \"#{h2s[id]}\""
          end
        end
      end
    end
    abort(bad.uniq.join("\n")) unless bad.empty?
  ' "$SITE" >"$tmp" 2>&1; then
  pass "TOC entries match the headings they link to"
else
  fail "post(s) with a TOC entry that is empty or differs from its heading (heading-text extraction broke), or the check itself errored:"
  sed "s#^$SITE/#          #" "$tmp"
fi

# --- document outline: exactly one h1 per page ---------------------------
# The header brand is an h1 only on the homepage; every other page supplies
# its own. Zero means a page lost its heading, two means the banner regressed.
# diy.html is a bare meta-refresh stub with no page chrome, so it's exempt.
bad_h1=0
while IFS= read -r f; do
  n=$(grep -c '<h1' "$f")
  if [ "$n" -ne 1 ]; then
    fail "$(basename "$f"): expected exactly one h1, found $n (${f#"$SITE"/})"
    bad_h1=$((bad_h1 + 1))
  fi
done < <(find "$SITE" -name '*.html' -not -name 'diy.html')
[ "$bad_h1" -eq 0 ] && pass "every page has exactly one h1"

# --- homepage targets the author's name ----------------------------------
# seo_title exists so the homepage <title> can say who this site belongs to
# instead of "Home | diyaz". Losing it silently reverts the front matter win.
if grep -qE '<title>[^<]*Diyaz Yakubov[^<]*</title>' "$SITE/index.html"; then
  pass "homepage <title> contains 'Diyaz Yakubov'"
else
  fail "homepage <title> no longer targets 'Diyaz Yakubov'"
fi

# --- diy.html stays out of the sitemap -----------------------------------
if [ -f "$SITE/sitemap.xml" ] && grep -q 'diy\.html' "$SITE/sitemap.xml"; then
  fail "diy.html (a redirect stub) is back in sitemap.xml"
else
  pass "sitemap.xml omits diy.html"
fi

# --- post-page JSON-LD parses and carries the expected blocks -------------
# The about.html check below predates this one; posts render different blocks
# (BlogPosting with a multi-line excerpt, BreadcrumbList) and once shipped
# invalid JSON for years because nothing parsed them.
post_html=$(find "$SITE" -path "$SITE/2*" -name '*.html' | head -1)
if [ -n "$post_html" ]; then
  if ruby -rjson -e '
      html = File.read(ARGV[0])
      blocks = html.scan(%r{<script type="application/ld\+json">(.*?)</script>}m).flatten
      abort "no ld+json blocks found" if blocks.empty?
      types = blocks.each_with_index.map { |b, i|
        (JSON.parse(b)["@type"] rescue abort("block #{i} invalid: #{$!.message}"))
      }
      %w[BlogPosting BreadcrumbList].each { |t| abort "missing #{t}" unless types.include?(t) }
      puts types.join(", ")
    ' "$post_html" >"$tmp" 2>&1; then
    pass "post JSON-LD valid ($(cat "$tmp")) — ${post_html#"$SITE"/}"
  else
    fail "post JSON-LD invalid (${post_html#"$SITE"/}): $(cat "$tmp")"
  fi
else
  fail "no built post found to JSON-LD-check"
fi

# --- llms.txt is plain text, not a rendered page -------------------------
# robots.txt advertises this path via `LLMs-Txt:`, so a wrapped or empty file
# breaks a URL we tell crawlers to fetch.
if [ -f "$SITE/llms.txt" ]; then
  if head -1 "$SITE/llms.txt" | grep -q '^---$'; then
    fail "llms.txt leaks YAML front matter (layout: null lost?)"
  else
    pass "llms.txt has no front matter leak"
  fi

  if grep -qiE '<!doctype|<html|<body' "$SITE/llms.txt"; then
    fail "llms.txt was wrapped in HTML (layout applied?)"
  else
    pass "llms.txt is not HTML-wrapped"
  fi

  for heading in '## Projects' '## Research' '## Books' '## Areas of Expertise' '## Links'; do
    if grep -qF "$heading" "$SITE/llms.txt"; then
      pass "llms.txt has '$heading'"
    else
      fail "llms.txt missing '$heading'"
    fi
  done

  # Generated bullets must have a name. "- []" or "- :" means an item rendered
  # with a missing field.
  if grep -qE '^- \[\]|^- \[[^]]*\]\(\)|^- :' "$SITE/llms.txt"; then
    fail "llms.txt has a malformed bullet (empty name or empty link)"
  else
    pass "llms.txt bullets are well-formed"
  fi

  # A section heading with nothing under it means a group was scaffolded empty.
  if awk '/^## /{h=$0; getline; if ($0=="") {getline; if ($0=="" || $0 ~ /^## /) print h}}' \
       "$SITE/llms.txt" | grep -q .; then
    fail "llms.txt has a section heading with no content:"
    awk '/^## /{h=$0; getline; if ($0=="") {getline; if ($0=="" || $0 ~ /^## /) print "          "h}}' "$SITE/llms.txt"
  else
    pass "llms.txt has no empty sections"
  fi
fi

# --- projects.html and llms.txt agree with _data/projects.yml ------------
# This is the invariant the whole _data refactor exists to provide: one edit
# updates both outputs. Without this check, deleting projects from the YAML
# still passes CI.
if [ -f "$PROJECTS_DATA" ] && [ -f "$SITE/projects.html" ] && [ -f "$SITE/llms.txt" ]; then
  if ruby -ryaml -e '
      site, data_file = ARGV
      groups = YAML.load_file(data_file)
      page = File.read(File.join(site, "projects.html"))
      llms = File.read(File.join(site, "llms.txt"))
      errs, total, expected_in_llms = [], 0, 0

      groups.each do |g|
        (g["items"] || []).each do |item|
          name = item["name"]
          total += 1
          errs << "#{name.inspect} missing from projects.html" unless page.include?(name)
          if g["llms_section"]
            expected_in_llms += 1
            errs << "#{name.inspect} missing from llms.txt (llms_section: #{g["llms_section"]})" unless llms.include?(name)
          end
        end
      end

      rendered = page.scan(/class="project-card/).size + page.scan(/class="coming-soon-card/).size
      errs << "projects.html rendered #{rendered} card/tile(s) but the data has #{total} item(s)" unless rendered == total

      abort errs.join("\n") unless errs.empty?
      puts "#{total} item(s) on the page, #{expected_in_llms} mirrored in llms.txt"
    ' "$SITE" "$PROJECTS_DATA" >"$tmp" 2>&1; then
    pass "page/llms.txt match _data/projects.yml ($(cat "$tmp"))"
  else
    fail "page/llms.txt disagree with _data/projects.yml:"
    sed 's/^/          /' "$tmp"
  fi
else
  fail "cannot run parity check (missing $PROJECTS_DATA or build output)"
fi

# --- no unrendered Liquid in the files we generate ----------------------
# Scoped to generated files rather than all of _site, because blog posts can
# legitimately contain {{ }} inside code samples.
for f in llms.txt projects.html books.html about.html; do
  [ -f "$SITE/$f" ] || continue
  if grep -qE '\{\{|\{%' "$SITE/$f"; then
    fail "$f contains unrendered Liquid"
    grep -nE '\{\{|\{%' "$SITE/$f" | head -3 | sed 's/^/          /'
  else
    pass "$f has no unrendered Liquid"
  fi
done

# --- an item with image: "" used to emit url('.../projects/') -----------
if [ -f "$SITE/projects.html" ]; then
  if grep -qE "projects/'\)" "$SITE/projects.html"; then
    fail "projects.html has an empty project image URL"
  else
    pass "projects.html has no empty image URLs"
  fi
fi

# --- about.html JSON-LD still parses ------------------------------------
if [ -f "$SITE/about.html" ]; then
  if ruby -rjson -e '
      html = File.read(ARGV[0])
      blocks = html.scan(%r{<script type="application/ld\+json">(.*?)</script>}m).flatten
      abort "no ld+json blocks found" if blocks.empty?
      blocks.each_with_index { |b, i| JSON.parse(b) rescue abort("block #{i} invalid: #{$!.message}") }
      person = blocks.map { |b| JSON.parse(b) }.find { |d| d["knowsAbout"] }
      abort "no Person block with knowsAbout" unless person
      abort "knowsAbout is empty" if person["knowsAbout"].empty?
      puts "#{blocks.size} block(s), knowsAbout=#{person["knowsAbout"].size}"
    ' "$SITE/about.html" >"$tmp" 2>&1; then
    pass "about.html JSON-LD valid ($(cat "$tmp"))"
  else
    fail "about.html JSON-LD invalid: $(cat "$tmp")"
  fi
fi

# --- books.html and llms.txt agree with _data/books.yml -------------------
# Buy hrefs come from _includes/book-url.html, prices from book-price.html,
# covers from the data. A missing field renders as "https://www.amazon./..."
# (no store), "s?k=+Diyaz+Yakubov" (no title), an empty href (no
# site.author.amazon_store) or ".../books/" (no cover). All of those build
# fine and ship green, so every one is checked here. One FAIL line lists all
# problems, separated by "; ".
#
# Stores: the Amazon marketplaces KDP sells paperbacks in. A typo or a store
# Amazon doesn't run (amazon.fi) would otherwise pass as a link.
if [ -f "$BOOKS_DATA" ] && [ -f "$SITE/books.html" ] && [ -f "$SITE/llms.txt" ]; then
  if ruby -rjson -ryaml -e '
      site, data_file = ARGV
      html = File.read(File.join(site, "books.html"), encoding: "UTF-8")
      llms = File.read(File.join(site, "llms.txt"), encoding: "UTF-8")
      shelves = YAML.load_file(data_file)
      errs = []

      # Data: required fields.
      books = shelves.flat_map { |s| s["items"] || [] }
      books.each do |b|
        id = b["slug"] || b["name"].inspect
        errs << "#{id} has no slug" if b["slug"].to_s.empty?
        errs << "#{id} has no pitch" if b["pitch"].to_s.empty?
        eds = b["editions"] || []
        errs << "#{id} has no editions" if eds.empty?
        eds.each_with_index do |e, i|
          %w[title lang store].each { |k| errs << "#{id} edition #{i} has no #{k}" if e[k].to_s.empty? }
          errs << "#{id} edition #{i} has a price but no currency" if !e["price"].to_s.empty? && e["currency"].to_s.empty?
        end
        if b["home"] && !b["home"]["order"].is_a?(Numeric)
          errs << "#{id} home block has no numeric order"
        end
      end

      # Page and llms.txt: one card per book, every name present.
      books.each do |b|
        n = html.scan(/id="#{Regexp.escape(b["slug"].to_s)}"/).size
        errs << "#{b["slug"]} card rendered #{n} time(s) on books.html" unless n == 1
        errs << "#{b["name"].inspect} missing from llms.txt" unless llms.include?(b["name"].to_s)
      end
      errs << "llms.txt missing ## Books" unless llms.include?("\n## Books\n")

      # JSON-LD: parses, one entry per book, names and offers well-formed.
      blocks = html.scan(%r{<script type="application/ld\+json">(.*?)</script>}m).flatten
      parsed = blocks.map { |b| JSON.parse(b) rescue (errs << "invalid block: #{$!.message.lines.first.strip}"; nil) }.compact
      list = parsed.find { |d| d["@type"] == "ItemList" }
      if list.nil?
        errs << "no ItemList block" if errs.none? { |e| e.start_with?("invalid block") }
      else
        items = list["itemListElement"].to_a
        errs << "ItemList is empty" if items.empty?
        errs << "ItemList has #{items.size} entries but the data has #{books.size} book(s)" unless items.empty? || items.size == books.size
        items.each do |li|
          book = li["item"] || {}
          errs << "a JSON-LD Book has no name" unless book["name"].is_a?(String) && !book["name"].strip.empty?
          Array(book["workExample"]).each do |w|
            errs << "a JSON-LD edition of #{book["name"]} has no name" unless w["name"].is_a?(String) && !w["name"].strip.empty?
            if (o = w["offers"])
              errs << "offer price #{o["price"].inspect} for #{w["name"]} is not a number" unless o["price"].to_s.match?(/\A\d+(\.\d{1,2})?\z/)
              errs << "offer currency #{o["priceCurrency"].inspect} for #{w["name"]} is not ISO 4217" unless o["priceCurrency"].to_s.match?(/\A[A-Z]{3}\z/)
            end
          end
        end
      end

      # Chips: books.js opens on the edition for the country of the reader, so an
      # edition without one could never be chosen for anybody. Nor could one with
      # UK: browsers report the ISO code, GB.
      html.scan(/<button[^>]*class="edition-chip"[^>]*>/) do |chip|
        errs << "edition chip #{chip[/data-label="([^"]*)"/, 1]} has no country code (ISO 3166, so GB and not UK)" unless chip =~ /data-country="(?!UK)[A-Z]{2}"/
      end

      # Links: buy anchors, chip targets and the author-store link.
      stores = %w[com de co.uk se fr it es nl pl ca com.au co.jp com.br com.mx in].map { |s| Regexp.escape(s) }.join("|")
      ok = %r{\Ahttps://www\.amazon\.(#{stores})/(dp/[A-Z0-9]{10}|stores/[^/"]+/author/[A-Z0-9]+|s\?k=[^+&].*)\z}
      tags = html.scan(/<[^>]*\b(?:data-book-buy|data-author-store)\b[^>]*>/)
      hrefs = tags.map { |t| t[/\shref="([^"]*)"/, 1].to_s } + html.scan(/\sdata-url="([^"]*)"/).flatten
      if tags.empty?
        errs << "no buy links found"
      else
        bad = hrefs.reject { |h| h.match?(ok) }.map { |h| h.empty? ? "(empty href)" : h }.uniq
        errs << "bad buy link(s): #{bad.join(", ")}" unless bad.empty?
      end

      # Covers: every image the page shows or swaps in must exist.
      covers = html.scan(%r{\s(?:src|data-cover)="/(assets/images/books/[^"]*)"}).flatten.uniq
      covers.each do |c|
        if c.end_with?("/")
          errs << "empty cover path #{c}"
        elsif !File.size?(File.join(site, c))
          errs << "cover #{c} missing"
        end
      end

      abort errs.join("; ") unless errs.empty?
      puts "#{books.size} book(s), #{hrefs.size} link(s), #{covers.size} cover(s)"
    ' "$SITE" "$BOOKS_DATA" >"$tmp" 2>&1; then
    pass "books.html/llms.txt match _data/books.yml ($(cat "$tmp"))"
  else
    fail "books.html invalid: $(tr '\n' ' ' <"$tmp")"
  fi
else
  fail "cannot run books check (missing $BOOKS_DATA, books.html or llms.txt)"
fi

# --- posts.json feeds the newsletter announcer ----------------------------
# workers/subscribe/scripts/notify.ts reads this file from the build output
# to decide which posts to email. A malformed file stops announcements. A
# future-dated entry means this build published a post before its date (the
# announcer skips it, but the page is live). A failure here blocks the whole
# deploy, not just announcements. The --future validation build legitimately
# contains future posts, so CI sets CHECK_ALLOW_FUTURE=1 for that run only.
# .github/scripts/check-build-test.sh proves these branches still fail.
if [ -f "$SITE/posts.json" ]; then
  if ruby -rjson -rtime -e '
      posts = JSON.parse(File.read(ARGV[0]))
      abort "not an array" unless posts.is_a?(Array)
      abort "empty" if posts.empty?
      abort "#{posts.size} entries (max 10)" if posts.size > 10
      posts.each_with_index do |p, i|
        %w[url path title description date].each do |k|
          abort "entry #{i} missing #{k}" if p[k].to_s.strip.empty?
        end
        abort "entry #{i} url not on https://diyaz.dev/" unless p["url"].start_with?("https://diyaz.dev/")
        t = (Time.iso8601(p["date"]) rescue abort("entry #{i} date not ISO 8601: #{p["date"]}"))
        abort "entry #{i} is future-dated (#{p["date"]})" if ENV["CHECK_ALLOW_FUTURE"] != "1" && t > Time.now
      end
      puts "#{posts.size} entries"
    ' "$SITE/posts.json" >"$tmp" 2>&1; then
    pass "posts.json valid ($(cat "$tmp"))"
  else
    fail "posts.json invalid: $(cat "$tmp")"
  fi
else
  fail "posts.json missing from build"
fi

# --- search.json is the plain-text index behind the search box -------------
# assets/js/search.js escapes what it renders, so an entity left in the index
# (&amp; from strip_html) would show as "&amp;" and match "amp".
# .github/scripts/check-build-test.sh proves these branches still fail.
if [ -f "$SITE/search.json" ]; then
  if ruby -rjson -e '
      posts = (JSON.parse(File.read(ARGV[0])) rescue abort("not JSON"))
      abort "not an array" unless posts.is_a?(Array)
      abort "empty" if posts.empty?
      posts.each_with_index do |p, i|
        %w[title url content].each do |k|
          abort "entry #{i} missing #{k}" if p[k].to_s.strip.empty?
        end
        e = p.values_at("title", "content").join(" ")[/&(amp|lt|gt|quot|#39|nbsp|[lr][sd]quo);/]
        abort "entry #{i} holds HTML entity #{e}" if e
      end
      puts "#{posts.size} entries"
    ' "$SITE/search.json" >"$tmp" 2>&1; then
    pass "search.json valid ($(cat "$tmp"))"
  else
    fail "search.json invalid: $(cat "$tmp")"
  fi
fi

# --- feed.xml parses and its item content uses absolute URLs --------------
# RSS gives item content no base URL, so a root-relative href/src/poster is a
# dead link or broken image in most readers. feed.xml rewrites them with
# Liquid; this catches a regression, a doubled host, or a feed that stopped
# being well-formed XML. Protocol-relative "//" URLs are fine. -W0 because
# loading rexml can make RubyGems print warnings that bury the abort message.
if [ -f "$SITE/feed.xml" ]; then
  if ruby -W0 -rrexml/document -e '
      doc = (REXML::Document.new(File.read(ARGV[0])) rescue abort("not well-formed: #{$!.message.lines.first.strip}"))
      bodies = REXML::XPath.match(doc, "//item/content:encoded").map(&:text).compact
      abort "no item content" if bodies.empty?
      bad = bodies.join.scan(%r{\b(?:href|src|poster|srcset)="(?:/(?!/)|https?://[^/"]+https?:)[^"]*"}).uniq
      abort "root-relative or doubled URL(s): #{bad.first(3).join(" ")}" unless bad.empty?
      puts "#{bodies.size} items"
    ' "$SITE/feed.xml" >"$tmp" 2>&1; then
    pass "feed.xml valid ($(cat "$tmp"))"
  else
    fail "feed.xml invalid: $(cat "$tmp")"
  fi
else
  fail "feed.xml missing from build"
fi

# --- subscribe form follows the subscribe.enabled switch ------------------
# Disabled: no page may render it. Enabled: every post must, and the public
# Turnstile site key must be set or the form can never get a token. The switch
# is read from the repo's _config.yml, so a build made with extra --config
# overrides can disagree with this check; CI never uses overrides.
sub_enabled=$(ruby -ryaml -e 'puts((YAML.load_file(ARGV[0])["subscribe"] || {})["enabled"] == true)' "$REPO/_config.yml" 2>/dev/null)
case "$sub_enabled" in
  true|false) ;;
  *) fail "could not read subscribe.enabled from _config.yml" ;;
esac
if [ "$sub_enabled" = "true" ]; then
  missing=0
  for f in "$SITE"/2*/*/*/*.html; do
    [ -f "$f" ] || continue
    grep -q 'data-subscribe-form' "$f" || missing=$((missing + 1))
  done
  if [ "$missing" -eq 0 ]; then pass "subscribe form on every post"; else fail "$missing post(s) missing the subscribe form"; fi
  if grep -q 'data-subscribe-form' "$SITE/after-the-feed.html" 2>/dev/null; then
    pass "subscribe form on the After the Feed series page"
  else
    fail "after-the-feed.html is missing the subscribe form"
  fi
  if ruby -ryaml -e 'k = ((YAML.load_file(ARGV[0])["subscribe"] || {})["turnstile_site_key"]).to_s; abort if k.strip.empty?' "$REPO/_config.yml"; then
    pass "subscribe.turnstile_site_key is set"
  else
    fail "subscribe.enabled is true but subscribe.turnstile_site_key is empty"
  fi
elif [ "$sub_enabled" = "false" ]; then
  if grep -rl 'data-subscribe-form' "$SITE" --include='*.html' >"$tmp"; then
    fail "subscribe form rendered while subscribe.enabled is false:"
    sed 's/^/          /' "$tmp"
  else
    pass "no subscribe form while subscribe.enabled is false"
  fi
fi

for f in subscribe/index.html subscribed/index.html privacy/index.html; do
  if [ -s "$SITE/$f" ]; then pass "$f exists and is non-empty"; else fail "$f missing or empty"; fi
done

if [ -f "$SITE/sitemap.xml" ] && grep -q '/subscribed/' "$SITE/sitemap.xml"; then
  fail "/subscribed/ (a post-confirmation page) is in sitemap.xml"
else
  pass "sitemap.xml omits /subscribed/"
fi

# --- home lab -------------------------------------------------------------
# /homelab.html embeds _data/homelab.yml as JSON for the 3D scene. A typo in
# an uplink or tier would not break the build, just quietly break the scene,
# so validate the embedded data here. Messages match validate() in
# assets/js/homelab-layout.js. The page is public, so it must also never
# carry internal addresses or remote-access names (see _data/homelab.yml).
if [ -s "$SITE/homelab.html" ]; then
  pass "homelab.html exists and is non-empty"
  if err=$(ruby -rjson -e '
    html = File.read(ARGV[0])
    m = html.match(%r{<script type="application/json" id="homelab-data">(.*?)</script>}m)
    abort "no homelab-data block" unless m
    devices = (JSON.parse(m[1])["devices"] || [])
    abort "no devices" if devices.empty?
    tiers = %w[network servers gpu pis storage cooling]
    kinds = %w[nuc jetson seeed pi4 pi3 pi-zero switch router nas fan ruuvi]
    ids = {}
    devices.each do |d|
      id = d["id"].to_s
      abort "duplicate id #{id}" if ids[id]
      ids[id] = d
    end
    devices.each do |d|
      id = d["id"]
      abort "#{id} has unknown tier #{d["tier"]}" unless tiers.include?(d["tier"])
      abort "#{id} has unknown kind #{d["kind"]}" unless kinds.include?(d["kind"])
      up = d["uplink"]
      abort "#{id} uplink #{up} not found" if up && up != "internet" && !ids[up]
    end
    devices.each do |d|
      seen = {}
      cur = d
      while cur && cur["uplink"] && cur["uplink"] != "internet"
        abort "uplink cycle at #{d["id"]}" if seen[cur["id"]]
        seen[cur["id"]] = true
        cur = ids[cur["uplink"]]
      end
    end
  ' "$SITE/homelab.html" 2>&1); then
    pass "homelab data is valid"
  else
    fail "homelab data invalid: $err"
  fi
  # Private ranges (10/8, 172.16/12, 192.168/16), Tailscale's 100.x range,
  # the lab's internal ".lab" DNS names, and remote-access product names.
  if grep -qiE '\b10\.[0-9]+\.[0-9]+\.[0-9]+|\b100\.[0-9]+\.[0-9]+\.[0-9]+|\b192\.168\.[0-9]+\.[0-9]+|\b172\.(1[6-9]|2[0-9]|3[01])\.[0-9]+\.[0-9]+|\b[a-z0-9-]+\.lab\b|tailscale|magicdns|\.ts\.net' "$SITE/homelab.html"; then
    fail "homelab.html leaks private network details"
  else
    pass "homelab.html carries no internal addresses or remote-access names"
  fi
else
  fail "homelab.html missing or empty"
fi

if grep -q "location.href='/homelab.html'" "$SITE/index.html" && grep -q 'href="/homelab.html"' "$SITE/index.html"; then
  pass "index.html HomeLab tile links to /homelab.html"
else
  fail "index.html HomeLab tile does not link to /homelab.html"
fi

# --- blog tag filter data -------------------------------------------------
# The ?tag= filter reads each post's data-tags as a JSON list (see
# assets/js/blog-tags.js, unit-tested in blog-tags-test/). Anything else parses
# as "no tags", so a Liquid slip would empty every tag link without an error.
# Check the rendered attributes and that the module blog.html imports ships.
if err=$(ruby -rcgi -rjson -e '
    site = ARGV[0]
    html = File.read(File.join(site, "blog.html"))
    attrs = html.scan(/<li class="post-item" data-tags="([^"]*)"/).flatten
    abort "no post items" if attrs.empty?
    tagged = 0
    attrs.each_with_index do |a, i|
      list = JSON.parse(CGI.unescapeHTML(a)) rescue abort("post #{i} data-tags is not JSON: #{a}")
      abort "post #{i} data-tags is not a list of strings: #{a}" unless list.is_a?(Array) && list.all?(String)
      tagged += 1 unless list.empty?
    end
    abort "no post carries a tag" if tagged.zero?
    src = html[%r!import \{[^}]*\} from .(/assets/js/blog-tags\.js).!, 1]
    abort "blog.html does not import /assets/js/blog-tags.js" unless src
    abort "#{src} missing from the build" unless File.size?(File.join(site, src))
  ' "$SITE" 2>&1); then
  pass "blog tag filter data is valid"
else
  fail "blog tag filter invalid: $err"
fi

# --- home page product card ------------------------------------------------
# One slide per product with a `home` block in _data/projects.yml or
# _data/books.yml. A missing field renders as empty text or an empty CSS value
# rather than a build error. A slide may link out over https or to a card on
# /books.html (whose id must exist there), and its image may come from logos/
# or books/; the check accepts either form for any slide.
if err=$(ruby -e '
  site = ARGV[0]
  html = File.read(File.join(site, "index.html"))
  slides = html.scan(%r{<a class="product-slide[^"]*"(.*?)</a>}m).map(&:first)
  books_path = File.join(site, "books.html")
  books_html = File.exist?(books_path) ? File.read(books_path, encoding: "UTF-8") : ""
  abort "no product slides" if slides.empty?
  slides.each do |s|
    id = s[/data-product="([^"]*)"/, 1].to_s
    abort "a slide has no data-product" if id.empty?
    href = s[/href="([^"]*)"/, 1].to_s
    if (anchor = href[%r{\A/books\.html#(.+)\z}, 1])
      abort "#{id} link #{href} has no matching card on books.html" unless books_html.include?(%Q(id="#{anchor}"))
    else
      abort "#{id} link #{href} is neither https nor a /books.html card" unless href.start_with?("https://")
    end
    %w[--product-bg --product-fg --product-accent].each do |v|
      abort "#{id} colour #{v} missing" unless s =~ /#{v}: #[0-9A-Fa-f]{3,8};/
    end
    logo = s[%r{src="/(assets/images/(?:logos|books)/[^"]+)"}, 1]
    abort "#{id} has no logo" unless logo
    abort "#{id} logo #{logo} missing" unless File.size?(File.join(site, logo))
    { "name" => "product-name", "tagline" => "product-tagline", "cta" => "product-cta" }.each do |what, cls|
      text = s[%r{class="#{cls}">([^<]*)<}, 1].to_s.sub("&rarr;", "").strip
      abort "#{id} has no #{what}" if text.empty?
    end
  end
' "$SITE" 2>&1); then
  pass "home product card is complete"
else
  fail "home products invalid: $err"
fi

# --- favicons, home-screen icons and the web manifest ----------------------
# A wrong icon path is a silent 404: the page still renders, but a saved
# home-screen shortcut gets a blank tile. Every <link rel=icon|apple-touch-icon|
# manifest> on a built page and every icon the manifest lists must exist in
# the build, and the manifest needs a name or the shortcut has no label.
if err=$(ruby -rjson -rset -e '
  site = ARGV[0]
  problems = Set.new
  local = ->(href) { href.sub(%r{\Ahttps://diyaz\.dev}, "").sub(/[?#].*/, "") }
  manifests = Set.new
  Dir.glob(File.join(site, "**", "*.html")).each do |f|
    File.read(f, encoding: "UTF-8").scan(/<link\b[^>]*>/).each do |tag|
      rel = tag[/\brel="([^"]*)"/, 1].to_s
      next unless rel =~ /\A(?:(?:shortcut )?icon|apple-touch-icon|manifest)\z/
      href = local.(tag[/\bhref="([^"]*)"/, 1].to_s)
      next if href.start_with?("http") # another host: not ours to check
      manifests << href if rel == "manifest"
      problems << "#{rel} #{href.empty? ? "(empty href)" : href} missing" unless href.start_with?("/") && File.size?(File.join(site, href))
    end
  end
  problems << "no page links a manifest" if manifests.empty?
  manifests.each do |m|
    path = File.join(site, m)
    next unless File.size?(path)
    data = JSON.parse(File.read(path)) rescue (problems << "#{m} is not JSON"; next)
    %w[name short_name].each { |k| problems << "#{m} has no #{k}" if data[k].to_s.strip.empty? }
    icons = Array(data["icons"])
    problems << "#{m} lists no icons" if icons.empty?
    icons.each do |i|
      src = local.(i["src"].to_s)
      problems << "#{m} icon #{src} missing" unless src.start_with?("/") && File.size?(File.join(site, src))
    end
  end
  abort problems.to_a.join("; ") unless problems.empty?
' "$SITE" 2>&1); then
  pass "icons and web manifest resolve"
else
  fail "icons invalid: $err"
fi

echo
if [ "$fails" -gt 0 ]; then
  echo "$fails check(s) failed"
  exit 1
fi
echo "all checks passed"
