// Share links in the built site: every post's X (Twitter) link must parse to
// the post's whole title and its absolute URL, and the LinkedIn link to that
// URL. A title with "#", "&", "+" or "?" used to be cut off there, taking the
// url parameter with it ("How to run C# code in a browser." shared "How to
// run C").
// Needs a build first. Run:
//   bundle exec jekyll build && node --test '.github/scripts/share-test/*.test.mjs'
// SHARE_TEST_SITE=<dir> checks another build (default: _site).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const site = process.env.SHARE_TEST_SITE || join(repo, '_site');

// Enough of HTML's character references for titles and attributes here.
function decode(html) {
  return html
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&(quot|apos|lt|gt|nbsp|amp);/g, (_, n) =>
      ({ quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', amp: '&' })[n]);
}

function pages(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.html'))
    .map((e) => join(e.parentPath, e.name));
}

function attr(tag, name) {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? decode(m[1]) : null;
}

// The opening tag of the element carrying `cls` in its class list.
function tagWithClass(html, cls) {
  const m = new RegExp(`<(?:a|button)\\b[^>]*class="[^"]*\\b${cls}\\b[^>]*>`).exec(html);
  return m?.[0] ?? null;
}

function posts() {
  assert.ok(existsSync(site), `${site} not found: build the site first`);
  return pages(site).flatMap((file) => {
    const html = readFileSync(file, 'utf8');
    const x = tagWithClass(html, 'share-twitter');
    if (!x) return [];
    const title = /<h1 class="post-title">([\s\S]*?)<\/h1>/.exec(html);
    const canonical = /<link rel="canonical" href="([^"]*)"/.exec(html);
    return [{
      file,
      html,
      title: title && decode(title[1]).trim(),
      url: canonical && decode(canonical[1]),
      x,
    }];
  });
}

const all = posts();

test('the built site has posts with share buttons', () => {
  assert.ok(all.length > 10, `only ${all.length} posts found in ${site}`);
});

test('every X link carries the whole title and the absolute post URL', () => {
  for (const p of all) {
    assert.ok(p.title && p.url, `${p.file}: no title or canonical link`);
    const link = new URL(attr(p.x, 'href'));
    assert.equal(link.origin + link.pathname, 'https://twitter.com/intent/tweet', p.file);
    assert.equal(link.hash, '', `${p.file}: part of the link became a #fragment`);
    assert.equal(link.searchParams.get('text'), p.title, p.file);
    assert.equal(link.searchParams.get('url'), p.url, p.file);
    assert.match(p.url, /^https:\/\//, p.file);
  }
});

test('every LinkedIn link and copy button carries the absolute post URL', () => {
  for (const p of all) {
    const link = new URL(attr(tagWithClass(p.html, 'share-linkedin'), 'href'));
    assert.equal(link.searchParams.get('url'), p.url, p.file);
    assert.equal(link.hash, '', p.file);
    assert.equal(attr(tagWithClass(p.html, 'share-copy'), 'data-url'), p.url, p.file);
  }
});

test('the C# post shares its full title, not "How to run C"', () => {
  const post = all.find((p) => p.url.endsWith('/How-to-run-C-code-in-a-browser.html'));
  assert.ok(post, 'C# post not in the build');
  const link = new URL(attr(post.x, 'href'));
  assert.equal(link.searchParams.get('text'), 'How to run C# code in a browser.');
  assert.equal(link.searchParams.get('url'), post.url);
});

test('titles with quotes and apostrophes are not encoded twice', () => {
  const tricky = all.filter((p) => /["'’“”&]/.test(p.title));
  assert.ok(tricky.length > 0, 'no post title with quotes or apostrophes to check');
  for (const p of tricky) {
    const text = new URL(attr(p.x, 'href')).searchParams.get('text');
    assert.equal(text, p.title, p.file);
    assert.doesNotMatch(text, /&(amp|quot|#\d+|#x[0-9a-f]+);/i, p.file);
  }
});

test('share buttons have accessible names and hide their icons', () => {
  for (const p of all) {
    for (const cls of ['share-twitter', 'share-linkedin', 'share-copy']) {
      const tag = tagWithClass(p.html, cls);
      assert.ok(attr(tag, 'aria-label'), `${p.file}: ${cls} has no aria-label`);
    }
    assert.equal(attr(tagWithClass(p.html, 'share-copy'), 'type'), 'button', p.file);
    const section = /<div class="share-section">[\s\S]*?class="share-status"/.exec(p.html)?.[0] ?? '';
    assert.equal(section.match(/<svg\b/g)?.length, 3, `${p.file}: share icons not found`);
    for (const svg of section.match(/<svg\b[^>]*>/g) ?? []) {
      assert.equal(attr(svg, 'aria-hidden'), 'true', `${p.file}: ${svg}`);
    }
    assert.match(p.html, /<span class="share-status" role="status"><\/span>/, p.file);
  }
});
