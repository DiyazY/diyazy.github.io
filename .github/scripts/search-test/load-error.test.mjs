// Runs the real assets/js/search.js against small stubs for the DOM and fetch:
// what the search box shows when search.json loads, fails, or is retried.
// search.js is a module, so it is imported with document and fetch set as
// globals; a fresh ?n= query string gives every test its own instance.
// Run: node --test '.github/scripts/search-test/*.test.mjs'
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { THEMES, contrast } from '../contrast-test/wcag.mjs';

const realFetch = globalThis.fetch;
const realConsoleError = console.error;
let instance = 0;

// --- A minimal DOM: just what search.js touches ---------------------------
class El {
  constructor(doc, tag) {
    this.doc = doc;
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this.html = '';
    this.text = '';
    const set = new Set();
    this.classList = {
      add: (c) => set.add(c), remove: (c) => set.delete(c),
      contains: (c) => set.has(c), set,
    };
  }
  set className(v) { this.classList.set.clear(); v.split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c)); }
  get className() { return [...this.classList.set].join(' '); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, ev = {}) { for (const fn of this.listeners[type] || []) fn({ target: this, ...ev }); }
  detachAll() {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    // A focused element that leaves the page hands focus to <body>.
    if (this.doc.activeElement !== this.doc.body && !this.doc.activeElement.isConnected()) {
      this.doc.activeElement = this.doc.body;
    }
  }
  set innerHTML(v) { this.html = v; this.detachAll(); }
  get innerHTML() { return this.html; }
  append(...nodes) { for (const n of nodes) { n.parentNode = this; this.children.push(n); } }
  replaceChildren(...nodes) { this.html = ''; this.detachAll(); this.append(...nodes); }
  set textContent(v) { this.text = String(v); this.html = ''; this.detachAll(); }
  get textContent() {
    return this.text + this.html.replace(/<\/?mark>/g, '').replace(/<[^>]*>/g, ' ') + this.children.map(c => c.textContent).join(' ');
  }
  contains(n) { for (let p = n; p; p = p.parentNode) if (p === this) return true; return false; }
  isConnected() { return this.doc.body.contains(this); }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  querySelector(sel) {
    return this.all().find(e => sel.startsWith('.') ? e.classList.contains(sel.slice(1)) : e.tagName === sel.toUpperCase()) || null;
  }
  focus() { this.doc.moveFocus(this); }
  blur() { if (this.doc.activeElement === this) this.doc.moveFocus(this.doc.body); }
}

// The markup of _includes/search.html: wrapper > (input, #search-results).
function page({ fetch }) {
  const events = [];
  const errors = [];
  const listeners = {};
  const doc = {
    readyState: 'complete',
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    dispatchEvent: (ev) => { events.push({ type: ev.type, detail: ev.detail }); return true; },
    createElement: (tag) => new El(doc, tag),
    moveFocus(el) {
      const prev = doc.activeElement;
      if (prev === el) return;
      doc.activeElement = el;
      prev?.fire?.('blur');
      el.fire('focus');
    },
  };
  doc.body = new El(doc, 'body');
  doc.activeElement = doc.body;
  const wrapper = new El(doc, 'div');
  wrapper.className = 'search-wrapper';
  const input = new El(doc, 'input');
  input.value = '';
  const results = new El(doc, 'div');
  doc.body.append(wrapper);
  wrapper.append(input, results);
  doc.getElementById = (id) => ({ 'search-input': input, 'search-results': results }[id] || null);
  doc.querySelector = (sel) => (sel === '.search-wrapper' ? wrapper : null);

  globalThis.document = doc;
  globalThis.fetch = fetch;
  console.error = (...args) => errors.push(args);

  const p = {
    input, results, events, errors,
    searches: () => events.filter(e => e.type === 'site:search'),
    visible: () => results.classList.contains('visible'),
    shown: () => results.textContent.replace(/\s+/g, ' ').trim(),
    errorBox: () => results.querySelector('.search-load-error'),
    retryButton: () => results.querySelector('button'),
    focus: () => input.focus(),
    // Typing fires input; the debounced search runs 200ms later.
    type(value) { input.value = value; input.fire('input'); },
    key(key) { for (const fn of listeners.keydown || []) fn({ key, target: doc.activeElement, preventDefault() {} }); },
    clickOutside() { for (const fn of listeners.click || []) fn({ target: doc.body }); },
    // A click on an element inside the box: its own handler, then the document's.
    click(el) { el.fire('click'); for (const fn of listeners.click || []) fn({ target: el }); },
    tab(el) { el.focus(); },
  };
  return p;
}

async function load(opts) {
  const p = page(opts);
  await import(new URL(`../../../assets/js/search.js?n=${instance++}`, import.meta.url));
  return p;
}

// Settles pending promise chains (setImmediate is not mocked).
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
const tick = async (ms) => { mock.timers.tick(ms); await flush(); };

const ok = (data) => Promise.resolve(new Response(JSON.stringify(data), { status: 200 }));
const status = (code) => Promise.resolve(new Response('nope', { status: code }));
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const badJson = () => Promise.resolve(new Response('[{"title": "A",}]', { status: 200 }));

const POSTS = [
  { title: 'Homelab notes', url: '/homelab.html', content: 'racks and cables', date: '2026-01-01' },
  { title: 'Other', url: '/other.html', content: 'nothing relevant' },
];

// fetch stub answering each call with the next responder; counts calls.
function fetchSeq(...responders) {
  const f = (url) => {
    f.calls.push(url);
    const r = responders[Math.min(f.calls.length - 1, responders.length - 1)];
    return r();
  };
  f.calls = [];
  return f;
}

// fetch stub whose single answer the test releases by hand.
function fetchLater() {
  let release;
  const f = (url) => {
    f.calls.push(url);
    return new Promise((resolve, reject) => { release = { resolve, reject }; });
  };
  f.calls = [];
  f.fail = async () => { release.reject(new TypeError('Failed to fetch')); await flush(); };
  f.succeed = async (data) => { release.resolve(new Response(JSON.stringify(data))); await flush(); };
  return f;
}

const MESSAGE = "Search couldn't load. Check your connection and try again.";

test.beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
test.afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
  delete globalThis.document;
});

for (const [name, responder] of [['offline', offline], ['a 404', () => status(404)], ['a 500', () => status(500)], ['bad JSON', badJson]]) {
  test(`${name}: a 2+ character query shows the load error, once, and sends no event`, async () => {
    const p = await load({ fetch: fetchSeq(responder) });
    p.focus();
    p.type('ho');
    await tick(200);
    assert.equal(p.visible(), true);
    const box = p.errorBox();
    assert.ok(box, 'error box shown');
    assert.equal(box.getAttribute('role'), 'alert', 'announced');
    assert.ok(box.classList.contains('search-no-results'), 'styled like the no-results box');
    assert.match(p.shown(), new RegExp(MESSAGE.replace(/[.?]/g, '\\$&')));
    assert.equal(p.retryButton().textContent, 'Try again');
    assert.equal(p.retryButton().type, 'button');
    assert.doesNotMatch(p.shown(), /No results/);
    assert.equal(p.results.querySelector('.search-load-error'), box);
    assert.equal(p.results.children.length, 1, 'one message, not two');
    assert.deepEqual(p.searches(), [], 'no site:search event for a search that could not run');
    assert.equal(p.errors.length, 1, 'still logged');
  });
}

test('an HTTP error status is a failure even with a JSON body', async () => {
  const p = await load({ fetch: () => Promise.resolve(new Response('[]', { status: 503 })) });
  p.focus();
  p.type('ho');
  await tick(200);
  assert.ok(p.errorBox());
  assert.deepEqual(p.searches(), []);
});

test('Try again refetches and shows the results for the current query', async () => {
  const f = fetchSeq(offline, () => ok(POSTS));
  const p = await load({ fetch: f });
  p.focus();
  p.type('homelab');
  await tick(200);
  const button = p.retryButton();
  p.tab(button);
  p.click(button);
  assert.equal(p.visible(), true, 'the click inside the box does not close it');
  await flush();
  assert.equal(f.calls.length, 2);
  assert.equal(p.errorBox(), null, 'success clears the message');
  assert.match(p.shown(), /Homelab notes/);
  assert.equal(p.visible(), true);
  assert.deepEqual(p.searches().map(e => e.detail), [{ query: 'homelab', resultsCount: 1 }]);
  assert.equal(globalThis.document.activeElement, p.input, 'focus returns to the box, not <body>');
});

test('a retry that fails again keeps one message and resets the button', async () => {
  const f = fetchSeq(offline);
  const p = await load({ fetch: f });
  p.focus();
  p.type('ho');
  await tick(200);
  const box = p.errorBox();
  p.click(p.retryButton());
  assert.equal(p.retryButton().textContent, 'Trying again…');
  assert.equal(p.errorBox(), box, 'not re-rendered while retrying (no flash)');
  await flush();
  assert.equal(f.calls.length, 2);
  assert.equal(p.errorBox(), box, 'same box, not a second one');
  assert.equal(p.results.children.length, 1);
  assert.equal(p.retryButton().textContent, 'Try again');
  assert.deepEqual(p.searches(), []);
});

test('typing again retries, and the message stays put meanwhile', async () => {
  const f = fetchLater();
  const p = await load({ fetch: f });
  p.focus();
  p.type('ho');
  await f.fail();
  await tick(200);
  const box = p.errorBox();
  assert.ok(box);
  p.type('hom');
  assert.equal(f.calls.length, 2, 'the keystroke refetched');
  await tick(200);
  assert.equal(p.errorBox(), box, 'no flash while the retry is in flight');
  await f.succeed(POSTS);
  assert.equal(p.errorBox(), null);
  assert.match(p.shown(), /Homelab notes/);
});

test('one failed keystroke fetches once: the debounced search does not refetch', async () => {
  const f = fetchSeq(offline);
  const p = await load({ fetch: f });
  p.focus(); // fetch 1
  await flush();
  p.type('ho'); // fetch 2 (retry on input)
  await flush();
  await tick(200);
  await tick(1000);
  assert.equal(f.calls.length, 2);
  assert.equal(p.results.children.length, 1);
});

test('nothing is shown while the first load is in flight', async () => {
  const f = fetchLater();
  const p = await load({ fetch: f });
  p.focus();
  p.type('zz');
  await tick(200);
  assert.equal(p.visible(), false);
  assert.equal(p.shown(), '', 'no false "No results"');
  assert.deepEqual(p.searches(), []);
  await f.succeed(POSTS);
  assert.match(p.shown(), /No results found/);
  assert.equal(p.searches().length, 1);
});

test('a short query shows no error, and shortening the query hides it', async () => {
  const p = await load({ fetch: fetchSeq(offline) });
  p.focus();
  p.type('h');
  await tick(200);
  assert.equal(p.visible(), false);
  assert.equal(p.errorBox(), null);
  p.type('ho');
  await tick(200);
  assert.ok(p.errorBox());
  p.type('h');
  await tick(200);
  assert.equal(p.visible(), false);
  assert.equal(p.errorBox(), null);
});

test('a late failure does not pop up over a box emptied with Escape', async () => {
  const f = fetchLater();
  const p = await load({ fetch: f });
  p.focus();
  p.type('ho');
  await tick(200);
  p.key('Escape');
  await f.fail();
  assert.equal(p.visible(), false);
  assert.equal(p.errorBox(), null);
  assert.equal(p.input.value, '');
});

test('a late failure does not pop up after the query was shortened', async () => {
  const f = fetchLater();
  const p = await load({ fetch: f });
  p.focus();
  p.type('ho');
  p.type('h');
  await tick(200);
  await f.fail();
  assert.equal(p.visible(), false);
  assert.equal(p.errorBox(), null);
});

test('Escape from the Try again button and a click outside hide the message', async () => {
  const p = await load({ fetch: fetchSeq(offline) });
  p.focus();
  p.type('ho');
  await tick(200);
  p.clickOutside();
  assert.equal(p.visible(), false);
  p.type('hom');
  await flush();
  await tick(200);
  assert.equal(p.visible(), true);
  p.tab(p.retryButton());
  await tick(300); // the input's blur handler has run
  assert.equal(p.visible(), true, 'moving focus to the button does not hide it');
  p.key('Escape');
  assert.equal(p.visible(), false);
  assert.equal(p.input.value, '');
  assert.equal(p.errorBox(), null);
});

test('success path: results, one event with the true count, no error', async () => {
  const p = await load({ fetch: fetchSeq(() => ok(POSTS)) });
  p.focus();
  await flush();
  p.type('homelab');
  await tick(200);
  assert.match(p.shown(), /Homelab notes/);
  assert.equal(p.errorBox(), null);
  assert.deepEqual(p.searches().map(e => e.detail), [{ query: 'homelab', resultsCount: 1 }]);
  assert.deepEqual(p.errors, []);
});

test('a two-word query finds a post with the words apart and marks each', async () => {
  const p = await load({ fetch: fetchSeq(() => ok([
    ...POSTS,
    { title: 'Rack power', url: '/power.html', content: 'cables run under the homelab floor' },
  ])) });
  p.focus();
  await flush();
  p.type('cables  homelab');
  await tick(200);
  assert.match(p.shown(), /Homelab notes/);
  assert.match(p.shown(), /Rack power/);
  assert.doesNotMatch(p.shown(), /Other/);
  assert.match(p.results.innerHTML, /<mark>Homelab<\/mark> notes/);
  assert.match(p.results.innerHTML, /<mark>cables<\/mark> run under the <mark>homelab<\/mark> floor/);
  assert.deepEqual(p.searches().map(e => e.detail), [{ query: 'cables  homelab', resultsCount: 2 }]);
});

test('an empty but valid index says No results found', async () => {
  const f = fetchSeq(() => ok([]));
  const p = await load({ fetch: f });
  p.focus();
  await flush();
  p.type('anything');
  await tick(200);
  assert.match(p.shown(), /No results found/);
  assert.equal(p.errorBox(), null);
  assert.deepEqual(p.searches().map(e => e.detail), [{ query: 'anything', resultsCount: 0 }]);
  p.type('anythin');
  await tick(200);
  assert.equal(f.calls.length, 1, 'an empty index is loaded, not refetched');
});

test('the message is built from text, never parsed as HTML', () => {
  const source = readFileSync(new URL('../../../assets/js/search.js', import.meta.url), 'utf8');
  const fn = source.slice(source.indexOf('function showLoadError'), source.indexOf('// Perform search'));
  assert.ok(fn.length > 0);
  assert.doesNotMatch(fn, /innerHTML|insertAdjacentHTML|outerHTML/);
});

// End to end: the real fetch against a real HTTP server, failing then fixed.
test('end to end over HTTP: 500, then broken JSON, then a working index', async () => {
  const bodies = [[500, 'boom'], [200, '{not json'], [200, JSON.stringify(POSTS)]];
  const served = [];
  const server = createServer((req, res) => {
    served.push(req.url);
    const [code, body] = bodies[Math.min(served.length - 1, bodies.length - 1)];
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Real network I/O takes as long as it takes: wait for the state, up to 5s
  // (Date is not mocked here, only setTimeout).
  const settle = async () => {
    const deadline = Date.now() + 5000;
    while (!done() && Date.now() < deadline) await new Promise(r => setImmediate(r));
  };
  let done = () => false;
  try {
    const p = await load({ fetch: (url) => realFetch(new URL(url, base)) });
    p.focus();
    p.type('homelab');
    done = () => p.errorBox() !== null;
    await settle();
    await tick(200);
    assert.ok(p.errorBox(), 'HTTP 500 shows the message');
    p.click(p.retryButton());
    done = () => p.retryButton()?.textContent === 'Try again';
    await settle();
    assert.ok(p.errorBox(), 'broken JSON still shows it');
    p.click(p.retryButton());
    done = () => p.errorBox() === null;
    await settle();
    assert.match(p.shown(), /Homelab notes/);
    assert.deepEqual(served, ['/search.json', '/search.json', '/search.json']);
    assert.equal(p.searches().length, 1);
  } finally {
    server.close();
  }
});

// --- Styles: readable in every theme, 44px touch target on phones ---------
const css = readFileSync(new URL('../../../assets/css/search.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const decls = (body) => new Map([...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
const token = (value) => /var\(\s*(--[\w-]+)/.exec(value)?.[1];

test('the Try again button meets AA contrast in light and both dark themes', () => {
  const rule = decls(/(?:^|\})\s*\.search-retry\s*\{([^}]*)\}/.exec(css)[1]);
  const fg = token(rule.get('color'));
  const bg = token(rule.get('background-color'));
  assert.ok(fg && bg, 'button colours come from theme tokens');
  for (const [name, theme] of THEMES) {
    const ratio = contrast(theme.get(fg), theme.get(bg));
    assert.ok(ratio >= 4.5, `${name}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
  }
});

test('the Try again button is at least 44px tall on phones', () => {
  const media = /@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*)\}\s*$/.exec(css.trim())[1];
  const rule = decls(/\.search-retry\s*\{([^}]*)\}/.exec(media)[1]);
  assert.ok(parseInt(rule.get('min-height'), 10) >= 44);
  assert.ok(parseInt(rule.get('min-width'), 10) >= 44);
});

// "top: calc(100% + 8px)" is below the box only while the panel is positioned
// against .search-wrapper. With position: fixed, 100% is the viewport height,
// and on phones every result opened under the bottom edge of the screen.
test('the results panel hangs from the search box at every width', () => {
  const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .filter(([, selector]) => selector.split(',').some(s => /(^|\s)\.search-results$/.test(s.trim())));
  const positions = rules.map(([, , body]) => decls(body).get('position')).filter(Boolean);
  assert.deepEqual(positions, ['absolute']);
  assert.match(css, /\.search-wrapper\s*\{[^}]*position:\s*relative/);
});
