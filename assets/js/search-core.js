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

// Every post that matches, title matches first, otherwise in index order
// (newest first). Queries shorter than two characters match nothing.
export function search(prepared, query) {
  const q = fold(String(query).trim());
  if (q.length < 2) return [];
  const inTitle = [];
  const elsewhere = [];
  for (const item of prepared) {
    if (item._title.includes(q)) inTitle.push(item);
    else if (item._content.includes(q) || item._tags.includes(q)) elsewhere.push(item);
  }
  return inTitle.concat(elsewhere);
}

// A plain-text snippet of content around the first match.
export function excerpt(content, query) {
  const text = String(content || '');
  const q = fold(String(query).trim());
  const index = q ? fold(text).indexOf(q) : -1;
  if (index === -1) return text.length > 120 ? text.substring(0, 120) + '...' : text;

  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + q.length + 80);
  return (start > 0 ? '...' : '') + text.substring(start, end) +
    (end < text.length ? '...' : '');
}

// HTML for text with each match of query in <mark>. Matching runs on the raw
// text; each piece is escaped afterwards, so a mark never lands in an entity.
export function highlight(text, query) {
  const raw = String(text || '');
  const q = fold(String(query).trim());
  if (!q) return escapeHtml(raw);
  const folded = fold(raw);
  let html = '';
  let from = 0;
  let at;
  while ((at = folded.indexOf(q, from)) !== -1) {
    html += escapeHtml(raw.substring(from, at)) +
      '<mark>' + escapeHtml(raw.substring(at, at + q.length)) + '</mark>';
    from = at + q.length;
  }
  return html + escapeHtml(raw.substring(from));
}
