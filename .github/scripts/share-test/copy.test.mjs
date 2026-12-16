// Unit tests for assets/js/share-copy.js with small stubs for the clipboard
// API, document (textarea + execCommand) and the button.
// Run: node --test '.github/scripts/share-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyText, wireCopyButton, COPIED, FAILED } from '../../../assets/js/share-copy.js';

const URL_ = 'https://diyaz.dev/2019/12/11/How-to-run-C-code-in-a-browser.html';

// clipboard: 'ok' | 'refuse' | 'missing'; execCommand: 'ok' | 'false' | 'throw' | 'missing'
function setup({ clipboard = 'ok', execCommand = 'ok' } = {}) {
  const log = { clipboard: [], fallback: [], attached: 0, removed: 0 };
  const clip = clipboard === 'missing' ? undefined : {
    writeText: async (text) => {
      log.clipboard.push(text);
      if (clipboard === 'refuse') throw new Error('NotAllowedError');
    },
  };
  const doc = {
    activeElement: null,
    body: { appendChild: () => { log.attached++; } },
    createElement: () => {
      const area = {
        value: '', style: {},
        setAttribute() {},
        select() { log.selected = area.value; },
        remove() { log.removed++; },
      };
      return area;
    },
  };
  if (execCommand !== 'missing') {
    doc.execCommand = (cmd) => {
      log.fallback.push([cmd, log.selected]);
      if (execCommand === 'throw') throw new Error('SecurityError');
      return execCommand === 'ok';
    };
  }
  let onClick;
  const button = {
    focused: 0,
    getAttribute: (k) => (k === 'data-url' ? URL_ : null),
    addEventListener: (type, fn) => { if (type === 'click') onClick = fn; },
    focus() { this.focused++; },
  };
  doc.activeElement = button;
  const status = { textContent: '' };
  const timers = [];
  wireCopyButton(button, status, {
    clipboard: clip, document: doc, setTimeout: (fn, ms) => timers.push({ fn, ms }),
  });
  return { log, clip, doc, button, status, timers, click: () => onClick() };
}

test('copied with the clipboard API: says so, no fallback', async () => {
  const s = setup();
  s.doc.activeElement = null; // Safari doesn't focus a clicked button
  await s.click();
  assert.deepEqual(s.log.clipboard, [URL_]);
  assert.equal(s.log.fallback.length, 0);
  assert.equal(s.button.focused, 0, 'focus is left alone');
  assert.equal(s.status.textContent, COPIED);
  // The message clears itself after a moment.
  assert.equal(s.timers.length, 1);
  s.timers[0].fn();
  assert.equal(s.status.textContent, '');
});

test('clipboard refuses, the textarea fallback copies', async () => {
  const s = setup({ clipboard: 'refuse' });
  await s.click();
  assert.deepEqual(s.log.clipboard, [URL_]);
  assert.deepEqual(s.log.fallback, [['copy', URL_]]);
  assert.equal(s.log.attached, 1);
  assert.equal(s.log.removed, 1, 'textarea removed again');
  assert.equal(s.button.focused, 1, 'focus returns to the button');
  assert.equal(s.status.textContent, COPIED);
});

test('clipboard API missing, the fallback copies', async () => {
  const s = setup({ clipboard: 'missing' });
  await s.click();
  assert.deepEqual(s.log.fallback, [['copy', URL_]]);
  assert.equal(s.status.textContent, COPIED);
});

for (const execCommand of ['false', 'throw', 'missing']) {
  test(`both fail (execCommand ${execCommand}): failure text, never "copied"`, async () => {
    const s = setup({ clipboard: 'refuse', execCommand });
    await s.click();
    assert.equal(s.status.textContent, FAILED);
    assert.notEqual(s.status.textContent, COPIED);
    if (execCommand !== 'missing') assert.equal(s.log.removed, 1);
    assert.equal(s.timers.length, 0, 'the failure hint stays');
  });
}

test('clipboard missing and fallback refused: failure text', async () => {
  const s = setup({ clipboard: 'missing', execCommand: 'false' });
  await s.click();
  assert.equal(s.status.textContent, FAILED);
});

test('a failure after a success replaces "copied" and stops its timer', async () => {
  const s = setup();
  await s.click();
  assert.equal(s.status.textContent, COPIED);
  s.log.clipboard.length = 0;
  s.clip.writeText = async () => { throw new Error('NotAllowedError'); };
  s.doc.execCommand = () => false;
  await s.click();
  assert.equal(s.status.textContent, FAILED);
  s.timers[0].fn(); // the first click's timer fires late
  assert.equal(s.status.textContent, FAILED);
});

test('copyText reports the outcome and never throws', async () => {
  assert.equal(await copyText('x', {}), false);
  assert.equal(await copyText('x', { clipboard: { writeText: async () => {} } }), true);
  assert.equal(await copyText('x', { clipboard: { writeText: () => { throw new Error('sync'); } } }), false);
});
