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

test('every word must appear, in any field, not necessarily next to each other', () => {
  const index = prepareIndex([
    post('Kafka at work', 'later we moved the data to timescale'),
    post('Only Kafka', 'no second word here'),
    post('Split', 'body says kafka', 'timescale, db'),
  ]);
  assert.deepEqual(titles(search(index, 'kafka timescale')), ['Kafka at work', 'Split']);
  assert.deepEqual(titles(search(index, 'TIMESCALE   kafka')), ['Kafka at work', 'Split']);
  assert.deepEqual(titles(search(index, 'kafka\ttimescale db')), ['Split']);
  assert.deepEqual(search(index, 'kafka postgres'), []);
});

test('a double space still finds the phrase', () => {
  const index = prepareIndex([post('A', 'event streaming done right')]);
  assert.deepEqual(titles(search(index, 'event  streaming')), ['A']);
  assert.equal(highlight('event streaming', 'event  streaming'), '<mark>event streaming</mark>');
});

test('multi-word ranking: phrase in title, words in title, phrase in body or tags, rest', () => {
  const index = prepareIndex([
    post('Rest', 'go is fast, and so is rust'),
    post('Body phrase', 'about rust go interop'),
    post('Go then Rust', 'body'),
    post('Go and Rust', 'body'),
    post('Rest two', 'nothing', 'go, rust'),
    post('Rust Go tips', 'body'),
    post('Tag phrase', 'nothing', 'rust go'),
  ]);
  assert.deepEqual(titles(search(index, 'rust go')),
    ['Rust Go tips', 'Go then Rust', 'Go and Rust', 'Body phrase', 'Tag phrase', 'Rest', 'Rest two']);
});

test('a one-word query: title matches first, then index order', () => {
  const index = prepareIndex([
    post('Newest', 'mentions routine in passing'),
    post('Tagged', 'nothing', 'routine, ai'),
    post('One Routine', 'body'),
    post('Routines old', 'body'),
    post('Unrelated', 'body'),
  ]);
  assert.deepEqual(titles(search(index, '  routine ')),
    ['One Routine', 'Routines old', 'Newest', 'Tagged']);
});

test('one-letter words count for matching; short queries still match nothing', () => {
  const index = prepareIndex([
    post('Vitamin C', 'citrus'),
    post('Vitamin D', 'sun'),
  ]);
  assert.deepEqual(titles(search(index, 'vitamin c')), ['Vitamin C']);
  assert.deepEqual(titles(search(index, 'c vitamin')), ['Vitamin C']);
  assert.deepEqual(search(index, ' c '), []);
  assert.deepEqual(search(index, '\u00a0c\u00a0'), []);
});

test('a query of only one-letter words is looked up as the phrase', () => {
  const index = prepareIndex([
    post('Cocoa and bread', 'has an a, a b and a c, apart'),
    post('Plan', 'from a  to b'),
    post('Testing', 'we ran an a b test'),
  ]);
  assert.deepEqual(titles(search(index, 'b c')), []);
  assert.deepEqual(titles(search(index, 'a  b')), ['Cocoa and bread', 'Testing']);
  assert.equal(highlight('an a b test', 'a b'), 'an <mark>a b</mark> test');
});

test('regex characters in words are literal', () => {
  const index = prepareIndex([post('C++ and .NET', 'a (b) [c] $5 ^x* a|b ? \\d')]);
  assert.deepEqual(titles(search(index, 'c++ .net')), ['C++ and .NET']);
  assert.deepEqual(titles(search(index, '(b) [c] $5 ^x* a|b \\d ?')), ['C++ and .NET']);
  assert.deepEqual(search(index, '.* c++'), []);
  assert.equal(highlight('a+b or (c)', '(c) a+b'), '<mark>a+b</mark> or <mark>(c)</mark>');
});

test('highlight marks the phrase when present, otherwise each word', () => {
  assert.equal(highlight('kafka and timescale; kafka timescale', 'kafka timescale'),
    'kafka and timescale; <mark>kafka timescale</mark>');
  assert.equal(highlight('Kafka and Timescale', 'timescale kafka'),
    '<mark>Kafka</mark> and <mark>Timescale</mark>');
  assert.equal(highlight('Vitamin pills: a cure? C.', 'vitamin c'), '<mark>Vitamin</mark> pills: a cure? C.');
  assert.equal(highlight('Vitamin c', 'vitamin c'), '<mark>Vitamin c</mark>');
  assert.equal(highlight('a b c', 'x c'), 'a b c', 'one-letter words alone are never marked');
});

test('overlapping and touching word matches share one mark', () => {
  assert.equal(highlight('database', 'data base'), '<mark>database</mark>');
  assert.equal(highlight('abcd', 'abc bcd'), '<mark>abcd</mark>');
  assert.equal(highlight('xx timescaledb yy', 'scale timescale db'), 'xx <mark>timescaledb</mark> yy');
  assert.equal(highlight('timescaledb', 'timescaledb scale x'), '<mark>timescaledb</mark>', 'a match inside a longer one');
  assert.equal(highlight('a <= b && c', '&& <='), 'a <mark>&lt;=</mark> b <mark>&amp;&amp;</mark> c');
  assert.equal(highlight('<<x', '<< <x'), '<mark>&lt;&lt;x</mark>', 'escaped after merging');
  assert.equal(highlight('I’m Bob’s', "bob's i'm"), '<mark>I’m</mark> <mark>Bob’s</mark>');
});

test('excerpt centres on the phrase, else the first word the content has', () => {
  const pad = (s) => 'x'.repeat(200) + ' ' + s + ' ' + 'y'.repeat(200);
  assert.match(excerpt(pad('kafka timescale'), 'kafka timescale'), /^\.\.\.x+ kafka timescale y+\.\.\.$/);
  const apart = 'kafka ' + 'z'.repeat(200) + ' mid ' + 'w'.repeat(200);
  assert.match(excerpt(apart, 'nothere mid kafka'), /^\.\.\.z+ mid w+\.\.\.$/);
  assert.match(excerpt(pad('vitamin') + ' c', 'c vitamin'), /^\.\.\.x+ vitamin y+\.\.\.$/,
    'a one-letter word does not pick the snippet');
  assert.equal(excerpt('z'.repeat(130), 'qq rr'), 'z'.repeat(120) + '...');
});
