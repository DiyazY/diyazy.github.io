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
