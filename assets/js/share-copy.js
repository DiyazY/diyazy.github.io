// The "copy link" share button on posts (_layouts/post.html). Copies the
// post's canonical link and says in the status next to the button whether it
// worked. The clipboard API can be missing (old browsers, plain http) or
// refuse (permissions), so a hidden textarea with document.execCommand('copy')
// is the fallback. "Link copied" is shown only when one of them reported
// success. Unit-tested in .github/scripts/share-test/.

export const COPIED = 'Link copied';
export const FAILED = "Couldn't copy. The link is in the address bar.";

// The old way: select text in a hidden textarea and copy the selection.
// execCommand returns false (or throws) when the browser refuses.
function copyWithTextarea(text, doc) {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const area = doc.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '-9999px';
  area.style.opacity = '0';
  doc.body.appendChild(area);
  try {
    area.select();
    return doc.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

// true when the text reached the clipboard, false otherwise. Never throws.
export async function copyText(text, { clipboard, document: doc } = {}) {
  if (typeof clipboard?.writeText === 'function') {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Refused: try the fallback below.
    }
  }
  return copyWithTextarea(text, doc);
}

// Wires one copy button to its status element. The link comes from the
// button's data-url (the post's absolute URL), not from location.href, so
// query strings and #fragments aren't shared. env: { clipboard, document,
// setTimeout }; the browser globals by default.
export function wireCopyButton(button, status, env = {}) {
  const {
    clipboard = globalThis.navigator?.clipboard,
    document: doc = globalThis.document,
    setTimeout: later = globalThis.setTimeout,
  } = env;
  let clearTimer = 0;

  button.addEventListener('click', async () => {
    const url = button.getAttribute('data-url') || doc?.location?.href || '';
    // Cleared first so an earlier "Link copied" never stands next to a
    // failed attempt, and a repeated message is announced again.
    status.textContent = '';
    const ok = await copyText(url, { clipboard, document: doc });
    // The textarea fallback takes the focus; give it back to the button.
    if (doc?.activeElement !== button) button.focus?.();
    status.textContent = ok ? COPIED : FAILED;
    // Success fades after a moment; the failure hint stays until next click.
    if (ok && later) {
      const shown = ++clearTimer;
      later(() => { if (shown === clearTimer) status.textContent = ''; }, 4000);
    } else {
      clearTimer++;
    }
  });
}
