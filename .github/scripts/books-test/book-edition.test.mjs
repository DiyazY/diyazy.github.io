// Unit tests for assets/js/book-edition.js.
// Run: node --test '.github/scripts/books-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { editionFor } from '../../../assets/js/book-edition.js';

const EDITIONS = [
  { name: 'us', country: 'US', lang: 'en' },
  { name: 'uk', country: 'GB', lang: 'en' },
  { name: 'ca', country: 'CA', lang: 'en' },
  { name: 'fi-en', country: 'FI', lang: 'en' },
  { name: 'fi-fi', country: 'FI', lang: 'fi' },
  { name: 'fi-sv', country: 'FI', lang: 'sv' },
];
const pick = (languages) => EDITIONS[editionFor(EDITIONS, languages)].name;

test('the reader\'s country decides, their language chooses within it', () => {
  assert.equal(pick(['en-GB', 'en']), 'uk');
  assert.equal(pick(['en-CA']), 'ca');
  assert.equal(pick(['fi-FI', 'fi', 'en-US', 'en']), 'fi-fi');
  assert.equal(pick(['sv-FI']), 'fi-sv');
  assert.equal(pick(['en-FI']), 'fi-en');
});

test('a language without a region counts as its likely country', () => {
  assert.equal(pick(['fi']), 'fi-fi');
  assert.equal(pick(['en']), 'us');
});

test('a country edition fits even when none is in the reader\'s language', () => {
  assert.equal(pick(['fr-CA']), 'ca');
  assert.equal(pick(['ru-FI']), 'fi-en');
});

test('Swedish in Sweden does not get the edition for Finland', () => {
  assert.equal(pick(['sv-SE', 'sv', 'en-US', 'en']), 'us');
  assert.equal(pick(['sv']), 'us');
});

test('the most preferred language with an edition wins', () => {
  assert.equal(pick(['de-DE', 'en-GB', 'fi-FI']), 'uk');
  assert.equal(pick(['en-US', 'fi-FI']), 'us');
});

test('nothing usable gives the default edition', () => {
  for (const languages of [undefined, [], [''], ['not a tag', '*'], ['ja-JP']]) {
    assert.equal(pick(languages), 'us');
  }
  assert.equal(pick(['*', 'en-GB']), 'uk'); // a bad tag doesn't stop the rest
  assert.equal(editionFor([{ lang: 'en' }, { lang: 'fi' }], ['fi-FI']), 0); // no country set
});
