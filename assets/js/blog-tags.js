// Tag matching for the /blog.html filter. Each post's tags reach the page as
// a JSON list in data-tags, so a tag is compared whole: "art" must not match
// "startup", and a tag with a space in it stays one tag. Pure functions, no
// DOM, so they are unit-tested in .github/scripts/blog-tags-test/.

// data-tags attribute -> lowercase tag list. Anything that is not a JSON
// array (missing, empty, malformed) counts as no tags.
export function parseTags(attr) {
  let list;
  try {
    list = JSON.parse(attr);
  } catch {
    return [];
  }
  return Array.isArray(list) ? list.map(t => String(t).toLowerCase()) : [];
}

// True when the post carries exactly `tag`, ignoring case.
export function hasTag(attr, tag) {
  return parseTags(attr).includes(String(tag).toLowerCase());
}

// --- List state in the URL ------------------------------------------------
// /blog.html?tag=ai&page=2 keeps the chosen tag and page, so a page of the
// list can be linked, reloaded and reached again with Back. "All" and page 1
// are the defaults and are left out of the URL.

// Number of pages for `total` posts; at least 1, so page 1 always exists.
export function pageCount(total, perPage) {
  return Math.max(1, Math.ceil(total / perPage));
}

// Raw ?page= value -> a page in 1..count. Missing or not a whole number
// gives 1; zero, negative or too large values are clamped.
export function clampPage(raw, count) {
  const n = /^\d+$/.test(String(raw ?? '').trim()) ? Number(raw) : 1;
  return Math.min(Math.max(n, 1), Math.max(1, count));
}

// location.search -> { tag, page }. tag is lowercase, 'all' when missing;
// page is the raw string (or null), to clamp once the page count is known.
export function readListState(search) {
  const params = new URLSearchParams(search);
  return {
    tag: params.get('tag')?.toLowerCase() || 'all',
    page: params.get('page'),
  };
}

// The URL for a list state, keeping other query parameters and the hash.
export function listUrl(href, { tag, page }) {
  const url = new URL(href);
  url.searchParams.delete('tag');
  url.searchParams.delete('page');
  if (tag && tag !== 'all') url.searchParams.set('tag', tag);
  if (page > 1) url.searchParams.set('page', String(page));
  return url.href;
}
