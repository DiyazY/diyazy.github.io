// WCAG 2.1 AA contrast for the body-text colour tokens in assets/css/variables.css.
// Run: node --test '.github/scripts/contrast-test/*.test.mjs'
//
// Every text token (--color-text, --color-text-light, --color-text-muted) must reach
// 4.5:1 against the two surfaces text sits on: the page (--color-bg) and cards and
// panels (--color-bg-secondary). Checked for the light theme, the dark theme set by
// the toggle ([data-theme="dark"]) and the dark theme picked by the system preference.
//
// On --color-bg-tertiary (hover and tag fills) only --color-text-light is checked.
// Not covered: the accent gold (brand colour, used for links and headings) and the
// translucent header/footer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../../assets/css/variables.css', import.meta.url), 'utf8');

const TEXT = ['--color-text', '--color-text-light', '--color-text-muted'];
const SURFACES = ['--color-bg', '--color-bg-secondary'];
const AA = 4.5;

// The declarations inside the first `{ ... }` after `selector` (blocks hold no nested braces).
export function block(source, selector) {
  const start = source.indexOf(selector);
  if (start < 0) throw new Error(`selector not found: ${selector}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  const vars = new Map();
  for (const m of source.slice(open + 1, close).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    vars.set(m[1], m[2].trim());
  }
  return vars;
}

export function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`expected an opaque #rrggbb colour, got ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = block(css, ':root {');
const darkToggle = block(css, '[data-theme="dark"] {');
const darkSystem = block(css, ':root:not([data-theme="light"]) {');

test('contrast maths matches the WCAG reference values', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#ffffff', '#ffffff'), 1);
  assert.equal(Math.round(contrast('#777777', '#ffffff') * 100) / 100, 4.48);
});

for (const [name, theme] of [['light', light], ['dark (toggle)', darkToggle], ['dark (system)', darkSystem]]) {
  for (const text of TEXT) {
    for (const surface of SURFACES) {
      test(`${name}: ${text} on ${surface} meets AA (${AA}:1)`, () => {
        const fg = theme.get(text);
        const bg = theme.get(surface);
        assert.ok(fg && bg, `${text} or ${surface} missing from the ${name} theme`);
        const ratio = contrast(fg, bg);
        assert.ok(ratio >= AA, `${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
      });
    }
  }

  test(`${name}: muted text stays lighter than secondary text`, () => {
    const bg = theme.get('--color-bg');
    const muted = contrast(theme.get('--color-text-muted'), bg);
    const secondary = contrast(theme.get('--color-text-light'), bg);
    assert.ok(muted < secondary, `muted ${muted.toFixed(2)} vs text-light ${secondary.toFixed(2)}`);
  });
}

test('the system-preference dark theme repeats the toggle dark theme', () => {
  assert.deepEqual(Object.fromEntries(darkSystem), Object.fromEntries(darkToggle));
});

test('the system-preference theme sits inside a dark media query', () => {
  assert.match(css, /@media\s*\(\s*prefers-color-scheme:\s*dark\s*\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{/);
});

// Tags and the search shortcut badge put --color-text-light on --color-bg-tertiary.
// (Muted text is only ~4.35:1 there, so it must not be used on tertiary fills.)
for (const [name, theme] of [['light', light], ['dark (toggle)', darkToggle], ['dark (system)', darkSystem]]) {
  test(`${name}: --color-text-light on --color-bg-tertiary meets AA (${AA}:1)`, () => {
    const fg = theme.get('--color-text-light');
    const bg = theme.get('--color-bg-tertiary');
    assert.ok(fg && bg, `--color-text-light or --color-bg-tertiary missing from the ${name} theme`);
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= AA, `${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
  });
}
