// Unit tests for assets/js/blog-tags.js (no DOM).
// Run: node --test '.github/scripts/blog-tags-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTags, hasTag } from '../../../assets/js/blog-tags.js';

// data-tags as blog.html renders it: {{ post.tags | jsonify | escape }},
// which the browser hands back unescaped in dataset.tags.
const attr = (tags) => JSON.stringify(tags);

test('parseTags reads the JSON list and lowercases each tag', () => {
  assert.deepEqual(parseTags(attr(['AI', 'Data-Center'])), ['ai', 'data-center']);
});

test('parseTags treats a missing or malformed attribute as no tags', () => {
  assert.deepEqual(parseTags(undefined), []);
  assert.deepEqual(parseTags(''), []);
  assert.deepEqual(parseTags('ai data'), []);
  assert.deepEqual(parseTags('{"ai":1}'), []);
});

test('matches a whole tag, case-insensitively', () => {
  assert.equal(hasTag(attr(['art', 'business']), 'art'), true);
  assert.equal(hasTag(attr(['Art']), 'ART'), true);
});

// Each of these listed the post under the old substring rule
// (post.dataset.tags.includes(tag) on the space-joined tags).
test('does not match a tag that merely contains the chosen one', () => {
  assert.equal(hasTag(attr(['saas', 'startup']), 'art'), false);
  assert.equal(hasTag(attr(['monitoring', 'maintenance']), 'ai'), false);
  assert.equal(hasTag(attr(['failure-to-success']), 'ai'), false);
  assert.equal(hasTag(attr(['ai-assisted-ops']), 'ai'), false);
  assert.equal(hasTag(attr(['data-center']), 'data'), false);
  assert.equal(hasTag(attr(['software-architecture']), 'architecture'), false);
});

test('does not match across two neighbouring tags', () => {
  assert.equal(hasTag(attr(['home', 'lab']), 'home lab'), false);
});

test('a tag containing a space matches as a whole', () => {
  assert.equal(hasTag(attr(['home lab', 'diy']), 'home lab'), true);
  assert.equal(hasTag(attr(['home lab']), 'home'), false);
});

test('an unknown tag matches nothing', () => {
  assert.equal(hasTag(attr(['ai', 'data']), 'no-such-tag'), false);
  assert.equal(hasTag(attr([]), 'ai'), false);
});
