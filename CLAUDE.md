# diyaz.dev — notes for agents

The personal site and blog of Diyaz Yakubov at https://diyaz.dev. Jekyll 4,
hosted on GitHub Pages, DNS on Cloudflare. This file is excluded from the
build in `_config.yml`.

## Merging to main publishes the live site

`.github/workflows/build.yml` builds every PR. On `main` (a push, the
Wednesday cron, or a manual run) it also deploys `_site` to GitHub Pages.
Treat a merge to `main` as publishing. With `NOTIFY_ENABLED` on, a merge
can also email subscribers (see "Newsletter" below).

## Build and test

What CI runs, in order. Run them from the repo root in a UTF-8 shell
(`export LANG=en_US.UTF-8`), otherwise Ruby reports false failures. If this
list and `build.yml` disagree, `build.yml` is right.

```bash
bundle install
bundle exec ruby ./.github/scripts/medium-sync-test/run_tests.rb
JEKYLL_ENV=production bundle exec jekyll build --trace --strict_front_matter
./.github/scripts/check-build.sh _site
node --test '.github/scripts/homelab-test/*.test.mjs'
node --test '.github/scripts/contrast-test/*.test.mjs'
node --test '.github/scripts/blog-tags-test/*.test.mjs'
node --test '.github/scripts/books-test/*.test.mjs'
node --test '.github/scripts/theme-test/*.test.mjs'
node --test '.github/scripts/shortcuts-test/*.test.mjs'
node --test '.github/scripts/search-test/*.test.mjs'
node --test '.github/scripts/share-test/*.test.mjs'
./.github/scripts/check-build-test.sh _site
# future-dated posts too (throwaway output, never deployed)
JEKYLL_ENV=production bundle exec jekyll build --future --trace --strict_front_matter -d _site_future
CHECK_ALLOW_FUTURE=1 ./.github/scripts/check-build.sh _site_future
```

Subscribe Worker (Node 24), from `workers/subscribe/`:

```bash
npm ci && npm run typecheck && npm test && npm run build:check
```

`package.json` has an `overrides` entry that sets miniflare's `ws` to
`^8.23.4`, because miniflare pins an older ws with known advisories. Remove
it when miniflare depends on ws 8.23.4 or later.

Browser end-to-end tests (Playwright, Chromium, 390 px and 1280 px) run
against the built `_site` from a local static server, with every outside host
blocked; CI: `.github/workflows/browser-test.yml`. From
`e2e/`, after the production build:

```bash
npm ci && npx playwright install chromium && npx playwright test
```

Image checks: `python3 .github/scripts/optimize-images.py check`. Its tests
run in CI as their own job and need Pillow:

```bash
python3 -m pip install -r .github/scripts/optimize-images-test/requirements.txt
python3 -m unittest discover -s .github/scripts/optimize-images-test
```

Local preview: `bundle exec jekyll serve`. Analytics load only when
`JEKYLL_ENV=production`. Never commit `_site/` or `_site_future/`.

## Writing posts

- **On the site first (the normal way).** Add `_posts/YYYY-MM-DD-slug.md`
  using the fields in `docs/post-template.md`. A post dated in the future
  stays hidden (`future: false`) until a build runs after its date. The
  Wednesday cron in `build.yml` does that rebuild.
- **Synced from Medium (rare, one-off).** `medium_to_md.rb` turns the Medium
  RSS feed into posts with `original_link` set, which shows the "Originally
  published on Medium" badge. `.github/workflows/sync-medium.yml` runs it by
  hand only (`workflow_dispatch`) and opens a PR. The daily schedule was
  removed because it re-imported posts that were cross-posted from here.
  Locally: `ruby ./medium_to_md.rb diyaz.yakubov ./_posts`.

## Newsletter: what happens when a post is published

The `notify` job in `build.yml` runs only on `main`, only when the repo
variable `NOTIFY_ENABLED` is `true`, and only after `deploy` and `worker`
succeed. It runs `workers/subscribe/scripts/notify.ts` on the `posts.json`
from that same build (the 10 newest published posts). Code:
`workers/subscribe/src/notify/`.

1. It skips a post dated before `ANNOUNCE_SINCE` (the job fails if that
   variable is missing or not a date), dated in the future, or already
   having a Resend broadcast. The broadcast name is a hash of the post's
   URL path. So a new title is not sent again, but a new front-matter `date`
   (day) or filename slug makes a new URL and counts as a new post.
2. If more than 3 posts qualify, it sends nothing and fails.
3. It waits until each post URL returns 200 (10 tries, 30 s apart).
4. For each post it creates a Resend broadcast to the subscriber segment
   for the "New posts" topic (`TOPIC_NEW_POSTS_ID`), set to send 2 hours
   later. The email has the post title, `description` (falls back to the
   excerpt) and link. It also emails a heads-up to `NOTIFY_REPLY_TO`. To
   stop a send, cancel the broadcast in Resend within those 2 hours.
5. A manual run with `dry_run` only lists what it would announce. On `main` it
   still deploys the site.

Sign-up (double opt-in, Turnstile) is the same Worker, deployed by hand
with wrangler. See `docs/superpowers/specs/2026-09-24-subscribe-form-design.md`.

## Folder map

| Path | What it is |
|---|---|
| `_posts/` | Blog posts (Markdown) |
| `_layouts/` | `default.html` (head, meta, JSON-LD), `post.html`, `project.html`, `series.html` |
| `_includes/` | Header, footer, search, subscribe form, TOC, breadcrumbs, analytics |
| `_data/` | YAML for navigation, projects, books, programmes, profile, homelab |
| `assets/` | CSS, JS, images (`assets/images/posts/<post>/`), videos, resume PDF |
| `projects/` | Project pages (`layout: project`, content from `_data/projects.yml`) |
| Root `*.html` | Pages: home, blog, about, projects, books, series, subscribe, privacy, ... |
| `feed.xml`, `search.json`, `posts.json`, `llms.txt` | Generated feeds/indexes |
| `medium_to_md.rb` | Medium RSS to posts importer |
| `workers/subscribe/` | Cloudflare Worker for sign-up, and the post announcer (not built by Jekyll) |
| `.github/workflows/` | `build.yml` (build, deploy, notify), `sync-medium.yml` |
| `.github/scripts/` | `check-build.sh`, image optimiser, JS/Ruby tests |
| `docs/` | Design specs, plans and the post template (not published) |
| `ROADMAP.md` | Planning notes (not published) |
