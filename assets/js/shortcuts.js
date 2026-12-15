// When a key press may act as one of the site's shortcuts: "/" for search
// (assets/js/search.js), left and right arrows between posts
// (_layouts/post.html). Everything else belongs to the browser or to the
// field the reader is in: Alt+Left and Cmd+Left mean Back, and "/" in the
// subscribe form is just a character. Pure functions, unit-tested in
// .github/scripts/shortcuts-test/.

function isFormField(el) {
  return Boolean(el?.isContentEditable) ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el?.tagName);
}

function isPlainPress(e) {
  return !e.defaultPrevented && !e.isComposing &&
    !e.ctrlKey && !e.metaKey && !e.altKey && !isFormField(e.target);
}

// Shift is allowed: "/" is Shift+7 on Finnish and German keyboards.
export function isSearchShortcut(e) {
  return e.key === '/' && isPlainPress(e);
}

// -1 for the previous post, 1 for the next one, 0 when the press isn't ours.
// Code blocks and tables scroll sideways (assets/css/post.css), so with the
// focus inside one the arrows scroll it.
export function postStep(e) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0;
  if (!step || e.shiftKey || !isPlainPress(e)) return 0;
  return e.target?.closest?.('pre, table') ? 0 : step;
}
