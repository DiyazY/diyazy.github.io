// Runs assets/js/theme-toggle.js in node:vm with small stubs for document,
// localStorage and matchMedia.
// Run: node --test '.github/scripts/theme-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../../../assets/js/theme-toggle.js', import.meta.url), 'utf8');

function classList() {
  const set = new Set();
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), has: (c) => set.has(c) };
}

// stored: initial localStorage contents ({} by default); blocked: storage throws;
// readyState 'loading' is what a script in <head> sees: call ready() for DOMContentLoaded.
function load({ systemDark = false, stored = {}, blocked = false, readyState = 'complete' } = {}) {
  const attrs = {};
  const button = {
    attrs: {}, listeners: {},
    sun: { classList: classList() }, moon: { classList: classList() },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector(sel) { return sel === '.icon-sun' ? this.sun : sel === '.icon-moon' ? this.moon : null; },
  };
  const giscusMessages = [];
  const giscusFrame = {
    // JSON round-trip: the message is built in the vm realm, whose
    // Object.prototype differs from this one's (deepStrictEqual checks it).
    contentWindow: {
      postMessage: (msg, origin) => giscusMessages.push({ msg: JSON.parse(JSON.stringify(msg)), origin }),
    },
  };
  let domReady;
  const document = {
    readyState,
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = v; },
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
    },
    getElementById: (id) => (id === 'theme-toggle' ? button : null),
    querySelector: (sel) => (sel === 'iframe.giscus-frame' ? giscusFrame : null),
    addEventListener: (type, fn) => { if (type === 'DOMContentLoaded') domReady = fn; },
  };
  const store = { ...stored };
  const writes = [];
  const localStorage = {
    getItem(k) {
      if (blocked) throw new Error('SecurityError');
      return k in store ? store[k] : null;
    },
    setItem(k, v) {
      if (blocked) throw new Error('SecurityError');
      writes.push([k, v]);
      store[k] = String(v);
    },
  };
  let changeListener;
  const media = {
    matches: systemDark,
    addEventListener: (type, fn) => { if (type === 'change') changeListener = fn; },
  };
  const context = { document, localStorage, matchMedia: () => media };
  context.window = context;
  vm.runInNewContext(source, context);

  return {
    theme: () => attrs['data-theme'],
    button,
    store,
    writes,
    giscusMessages,
    ready: () => domReady(),
    click: () => button.listeners.click(),
    system(dark) {
      media.matches = dark;
      changeListener({ matches: dark });
    },
  };
}

test('follows the system when nothing is stored', () => {
  assert.equal(load({ systemDark: true }).theme(), 'dark');
  const light = load({ systemDark: false });
  assert.equal(light.theme(), 'light');
  assert.equal(light.button.attrs['aria-label'], 'Switch to dark mode');
  assert.equal(light.writes.length, 0);
});

test('a stored choice wins over the system', () => {
  assert.equal(load({ systemDark: true, stored: { 'theme-preference': 'light' } }).theme(), 'light');
});

test('a system change updates the page and button without storing', () => {
  const page = load({ systemDark: false });
  page.system(true);
  assert.equal(page.theme(), 'dark');
  assert.equal(page.button.attrs['aria-label'], 'Switch to light mode');
  assert.equal(page.button.sun.classList.has('hidden'), false);
  assert.equal(page.button.moon.classList.has('hidden'), true);
  assert.deepEqual(page.writes, []);
  assert.deepEqual(page.store, {});
});

test('a second system change is still followed', () => {
  const page = load({ systemDark: false });
  page.system(true);
  page.system(false);
  assert.equal(page.theme(), 'light');
  page.system(true);
  assert.equal(page.theme(), 'dark');
  assert.deepEqual(page.writes, []);
});

test('a click stores the choice, and later system changes are ignored', () => {
  const page = load({ systemDark: false });
  page.click();
  assert.equal(page.theme(), 'dark');
  assert.deepEqual(page.writes, [['theme-preference', 'dark']]);
  page.system(false);
  page.system(true);
  page.system(false);
  assert.equal(page.theme(), 'dark');
  page.click();
  assert.equal(page.theme(), 'light');
  assert.equal(page.store['theme-preference'], 'light');
});

test('a choice stored by another tab stops system following here', () => {
  const page = load({ systemDark: false });
  page.store['theme-preference'] = 'light';
  page.system(true);
  assert.equal(page.theme(), 'light');
});

test('a system change applies a different choice stored by another tab', () => {
  const page = load({ systemDark: false });
  page.store['theme-preference'] = 'dark';
  page.system(true);
  page.system(false);
  assert.equal(page.theme(), 'dark');
  assert.deepEqual(page.writes, []);
});

test('loaded in <head>: the button is set up at DOMContentLoaded with the current theme', () => {
  const page = load({ systemDark: false, readyState: 'loading' });
  assert.equal(page.theme(), 'light');
  assert.equal(page.button.listeners.click, undefined);
  page.system(true);
  page.ready();
  assert.equal(page.button.attrs['aria-label'], 'Switch to light mode');
  page.click();
  assert.equal(page.theme(), 'light');
  assert.deepEqual(page.writes, [['theme-preference', 'light']]);
});

test('with storage blocked the page follows the system and the toggle works', () => {
  const page = load({ systemDark: true, blocked: true });
  assert.equal(page.theme(), 'dark');
  page.system(false);
  assert.equal(page.theme(), 'light');
  page.click();
  assert.equal(page.theme(), 'dark');
  page.click();
  assert.equal(page.theme(), 'light');
  // The click holds for this page even though it could not be stored.
  page.system(true);
  assert.equal(page.theme(), 'light');
});

test('a stored value other than dark/light is ignored', () => {
  for (const junk of ['', 'auto', 'DARK', 'null', '"dark"']) {
    const page = load({ systemDark: true, stored: { 'theme-preference': junk } });
    assert.equal(page.theme(), 'dark', `stored ${JSON.stringify(junk)}`);
    page.system(false);
    assert.equal(page.theme(), 'light', `stored ${JSON.stringify(junk)} then system change`);
  }
});

test('Giscus gets the new theme on a system change and on a click', () => {
  const page = load({ systemDark: false });
  assert.equal(page.giscusMessages.length, 0);
  page.system(true);
  page.click();
  assert.deepEqual(page.giscusMessages, [
    { msg: { giscus: { setConfig: { theme: 'dark' } } }, origin: 'https://giscus.app' },
    { msg: { giscus: { setConfig: { theme: 'light' } } }, origin: 'https://giscus.app' },
  ]);
});
