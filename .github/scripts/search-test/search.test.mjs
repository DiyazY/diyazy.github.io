// Unit tests for assets/js/search-core.js (matching, ranking, highlighting).
// Run: node --test '.github/scripts/search-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fold, escapeHtml, prepareIndex, search, excerpt, highlight,
} from '../../../assets/js/search-core.js';

const post = (title, content, tags = '') => ({ title, content, tags, url: '/' + title });
const titles = (results) => results.map(r => r.title);

test('a straight apostrophe finds a curly one, and back', () => {
  const index = prepareIndex([
    post('Why I’m building it', 'kramdown made this curly'),
    post('Typed straight', "you're reading it"),
  ]);
  assert.deepEqual(titles(search(index, "I'm building")), ['Why I’m building it']);
  assert.deepEqual(titles(search(index, 'you’re')), ['Typed straight']);
  assert.deepEqual(titles(search(index, '“quoted”')), []);
  assert.deepEqual(
    titles(search(prepareIndex([post('A', 'say "quoted" here')]), '“quoted”')),
    ['A']);
});

test('fold keeps every index in place', () => {
  const text = 'I’M “BIG” \u{1F600} İx';
  assert.equal(fold(text).length, text.length);
  assert.equal(fold('Don’t'), "don't");
});

test('a typed space finds a no-break space', () => {
  const index = prepareIndex([post('A', 'it almost\u00a0wasn’t'), post('B', '10\u202fkm')]);
  assert.deepEqual(titles(search(index, "almost wasn't")), ['A']);
  assert.deepEqual(titles(search(index, '10 km')), ['B']);
  assert.equal(highlight('almost\u00a0there', 'almost there'), '<mark>almost\u00a0there</mark>');
});

test('a query with a letter that grows in lower case finds itself', () => {
  const index = prepareIndex([post('İstanbul', 'body')]);
  assert.deepEqual(titles(search(index, 'İstanbul')), ['İstanbul']);
  assert.equal(highlight('İstanbul', 'İSTANBUL'), '<mark>İstanbul</mark>');
});

test('highlight marks the original characters and escapes the rest', () => {
  assert.equal(highlight('Why I’m here', "i'm"), 'Why <mark>I’m</mark> here');
  assert.equal(highlight('a < b & c', 'b & c'), 'a &lt; <mark>b &amp; c</mark>');
  assert.equal(highlight('<script>x</script>', 'zz'), '&lt;script&gt;x&lt;/script&gt;');
  assert.equal(highlight('Ab ab AB', 'ab'), '<mark>Ab</mark> <mark>ab</mark> <mark>AB</mark>');
});

test('"amp" does not match an ampersand in plain text', () => {
  const index = prepareIndex([post('Tom & Jerry', 'R&D notes')]);
  assert.deepEqual(search(index, 'amp'), []);
  assert.equal(search(index, ' & ').length, 0); // under two characters once trimmed
  assert.deepEqual(titles(search(index, 'r&d')), ['Tom & Jerry']);
});

test('title matches come first, then body and tag matches in index order', () => {
  const index = prepareIndex([
    post('Newest', 'mentions routine in passing'),
    post('Tagged', 'nothing', 'routine, ai'),
    post('One Routine', 'body'),
  ]);
  assert.deepEqual(titles(search(index, 'routine')), ['One Routine', 'Newest', 'Tagged']);
});

test('queries under two characters match nothing', () => {
  const index = prepareIndex([post('a', 'a')]);
  assert.deepEqual(search(index, 'a'), []);
  assert.deepEqual(search(index, '  '), []);
});

test('excerpt is plain text around the match, curly or straight', () => {
  const content = 'x'.repeat(200) + ' it’s here ' + 'y'.repeat(200);
  const e = excerpt(content, "it's");
  assert.match(e, /^\.\.\.x+ it’s here y+\.\.\.$/);
  assert.equal(excerpt('short', 'zz'), 'short');
  assert.equal(excerpt('z'.repeat(130), 'qq'), 'z'.repeat(120) + '...');
});

test('escapeHtml covers attribute and text contexts', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`),
    '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});

// The index template must keep whole posts and decode what strip_html leaves.
test('search.json indexes whole posts as plain text', () => {
  const tpl = readFileSync(new URL('../../../search.json', import.meta.url), 'utf8');
  const line = tpl.split('\n').find(l => l.includes('"content"'));
  assert.doesNotMatch(line, /truncate/);
  assert.match(line, /replace: '&amp;', '&' \| jsonify/, '&amp; decoded last');
});
