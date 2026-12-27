// Matching, ranking and highlighting behind the site search box
// (assets/js/search.js). Pure functions over plain text, unit-tested in
// .github/scripts/search-test/.
//
// search.json holds plain text (no tags, no entities). Everything rendered
// from it goes through escapeHtml, so a title with "<" shows literally and
// "&" in a post is just a character to search for.

// Readers type straight quotes; titles and kramdown output have curly ones.
const QUOTES = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'",
  '“': '"', '”': '"', '„': '"', '‟': '"', '″': '"',
};

// No-break spaces (kramdown writes &nbsp; as U+00A0) match a typed space.
const SPACES = /[\u00a0\u202f]/;

// Lower case with curly quotes made straight, one UTF-16 unit in for one out,
// so an index into the folded string is the same index into the original.
export function fold(text) {
  let out = '';
  for (const ch of String(text)) {
    if (QUOTES[ch]) { out += QUOTES[ch]; continue; }
    if (SPACES.test(ch)) { out += ' '; continue; }
    const lower = ch.toLowerCase();
    out += lower.length === ch.length ? lower : ch;
  }
  return out;
}

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Adds the folded copies used for matching. Run once when the index loads.
export function prepareIndex(items) {
  return items.map(item => ({
    ...item,
    _title: fold(item.title || ''),
    _content: fold(item.content || ''),
    _tags: fold(item.tags || ''),
  }));
}

// The folded query as words (split on any run of whitespace) and as one phrase.
// Only one-letter words ("a b") are looked up as the phrase: letter by letter
// they are in nearly every post.
function terms(query) {
  const words = fold(String(query).trim()).split(/\s+/).filter(Boolean);
  const phrase = words.join(' ');
  return { words: marked(words).length ? words : [phrase], phrase };
}

// Words worth pointing at in a snippet or a mark: a one-letter word ("c" in
// "vitamin c") still has to match, but would light up every letter c.
function marked(words) {
  return words.filter(w => w.length > 1);
}

// Every post that has every word of the query somewhere in its title, content
// or tags. Order: the whole phrase in the title, every word in the title, the
// whole phrase in content or tags, then the rest; index order (newest first)
// within each. Queries shorter than two characters match nothing.
export function search(prepared, query) {
  const { words, phrase } = terms(query);
  if (phrase.length < 2) return [];
  const tiers = [[], [], [], []];
  for (const item of prepared) {
    const has = w => item._title.includes(w) || item._content.includes(w) || item._tags.includes(w);
    if (!words.every(has)) continue;
    if (item._title.includes(phrase)) tiers[0].push(item);
    else if (words.every(w => item._title.includes(w))) tiers[1].push(item);
    else if (item._content.includes(phrase) || item._tags.includes(phrase)) tiers[2].push(item);
    else tiers[3].push(item);
  }
  return tiers.flat();
}

// A plain-text snippet of content around the whole phrase, or failing that
// around the first word, in query order, that the content has (one-letter words
// are skipped).
export function excerpt(content, query) {
  const text = String(content || '');
  const folded = fold(text);
  const { words, phrase } = terms(query);
  let index = phrase ? folded.indexOf(phrase) : -1;
  let length = phrase.length;
  if (index === -1) {
    const word = marked(words).find(w => folded.includes(w));
    if (word) { index = folded.indexOf(word); length = word.length; }
  }
  if (index === -1) return text.length > 120 ? text.substring(0, 120) + '...' : text;

  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + length + 80);
  return (start > 0 ? '...' : '') + text.substring(start, end) +
    (end < text.length ? '...' : '');
}

// [start, end) of every non-overlapping match of needle in haystack.
function ranges(haystack, needle) {
  const found = [];
  let at = haystack.indexOf(needle);
  while (at !== -1) {
    found.push([at, at + needle.length]);
    at = haystack.indexOf(needle, at + needle.length);
  }
  return found;
}

// HTML for text with the whole phrase in <mark>, or each word longer than one
// letter when the phrase is not there; overlapping or touching matches share one
// mark. Matching runs on the folded text; fold keeps indexes in place, so the
// ranges cut the raw text. Each piece is escaped afterwards, so a mark never
// lands in an entity.
export function highlight(text, query) {
  const raw = String(text || '');
  const { words, phrase } = terms(query);
  if (!phrase) return escapeHtml(raw);
  const folded = fold(raw);
  let found = ranges(folded, phrase);
  if (found.length === 0 && words.length > 1) {
    found = marked(words).flatMap(w => ranges(folded, w)).sort((a, b) => a[0] - b[0]);
  }
  const merged = [];
  for (const [s, e] of found) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  let html = '';
  let from = 0;
  for (const [s, e] of merged) {
    html += escapeHtml(raw.substring(from, s)) + '<mark>' + escapeHtml(raw.substring(s, e)) + '</mark>';
    from = e;
  }
  return html + escapeHtml(raw.substring(from));
}
