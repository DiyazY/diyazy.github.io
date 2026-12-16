// Unit tests for the ?tag= / ?page= helpers in assets/js/blog-tags.js.
// Run: node --test '.github/scripts/blog-tags-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageCount, clampPage, readListState, listUrl } from '../../../assets/js/blog-tags.js';

const BASE = 'https://diyaz.dev/blog.html';

test('pageCount rounds up and never goes below 1', () => {
  assert.equal(pageCount(11, 5), 3);
  assert.equal(pageCount(10, 5), 2);
  assert.equal(pageCount(1, 5), 1);
  assert.equal(pageCount(0, 5), 1);
});

test('clampPage keeps a valid page', () => {
  assert.equal(clampPage('1', 3), 1);
  assert.equal(clampPage('3', 3), 3);
  assert.equal(clampPage('02', 3), 2);
});

test('clampPage turns a missing or non-numeric page into 1', () => {
  for (const raw of [null, undefined, '', 'abc', '2abc', '1.5', '1e1', '0x2']) {
    assert.equal(clampPage(raw, 3), 1, `raw ${raw}`);
  }
});

test('clampPage clamps zero, negative and too large pages', () => {
  assert.equal(clampPage('0', 3), 1);
  assert.equal(clampPage('-2', 3), 1);
  assert.equal(clampPage('4', 3), 3);
  assert.equal(clampPage('99999999999999999999', 3), 3);
  assert.equal(clampPage('5', 0), 1);
});

test('readListState reads tag and page, with defaults', () => {
  assert.deepEqual(readListState(''), { tag: 'all', page: null });
  assert.deepEqual(readListState('?tag=AI&page=2'), { tag: 'ai', page: '2' });
  assert.deepEqual(readListState('?tag=home+lab'), { tag: 'home lab', page: null });
  assert.deepEqual(readListState('?tag='), { tag: 'all', page: null });
});

test('listUrl leaves out the defaults', () => {
  assert.equal(listUrl(BASE, { tag: 'all', page: 1 }), BASE);
  assert.equal(listUrl(`${BASE}?tag=ai&page=3`, { tag: 'all', page: 1 }), BASE);
});

test('listUrl writes tag and page', () => {
  assert.equal(listUrl(BASE, { tag: 'ai', page: 1 }), `${BASE}?tag=ai`);
  assert.equal(listUrl(BASE, { tag: 'all', page: 3 }), `${BASE}?page=3`);
  assert.equal(listUrl(BASE, { tag: 'ai', page: 2 }), `${BASE}?tag=ai&page=2`);
  assert.equal(listUrl(BASE, { tag: 'home lab', page: 2 }), `${BASE}?tag=home+lab&page=2`);
});

test('listUrl keeps other query parameters and the hash', () => {
  assert.equal(
    listUrl(`${BASE}?utm_source=x&page=2#top`, { tag: 'ai', page: 3 }),
    `${BASE}?utm_source=x&tag=ai&page=3#top`,
  );
  assert.equal(listUrl(`${BASE}?ref=a&tag=ai#x`, { tag: 'all', page: 1 }), `${BASE}?ref=a#x`);
});

test('listUrl round-trips through readListState', () => {
  const url = new URL(listUrl(BASE, { tag: 'data-center', page: 4 }));
  const state = readListState(url.search);
  assert.equal(state.tag, 'data-center');
  assert.equal(clampPage(state.page, 9), 4);
});
