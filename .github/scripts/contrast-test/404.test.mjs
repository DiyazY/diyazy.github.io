// The 404 page reads in the light theme, the toggled dark theme and the system dark theme.
// Run: node --test '.github/scripts/contrast-test/*.test.mjs'
//
// Collects every CSS rule for the error page (selectors with .error-page / .error-actions),
// from 404.html's own <style> blocks and from the stylesheets it links. Those rules:
// - name no colour directly (only var(--token)), and fade nothing with opacity;
// - for each `color`, take the rule's own background-color token, or, when the rule has
//   none or a transparent one, the panel the page sits on. The panel is
//   --color-panel-bg (95% opaque) over the steppe photo, so it always lands between
//   --color-bg and --color-bg-secondary in both themes; both are checked.
// Text and button labels need 4.5:1; the decorative big "404" (large text) needs 3:1,
// and so do keyboard focus outlines (non-text contrast).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, contrast } from './wcag.mjs';

const root = new URL('../../../', import.meta.url);
const page = readFileSync(new URL('404.html', root), 'utf8');

const SURFACES = ['--color-bg', '--color-bg-secondary'];
const AA = 4.5;
const LARGE = 3;

function pageCss() {
  const inline = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
  const linked = [...page.matchAll(/<link[^>]+href="[^"]*?\/(assets\/css\/[\w.-]+\.css)"/g)]
    .map((m) => readFileSync(new URL(m[1], root), 'utf8'));
  return [...inline, ...linked].join('\n');
}

// [{ selector, decls: Map(property -> value) }] for rules about the error page.
function errorRules(css) {
  const rules = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim();
    if (!/\.error-(page|actions)\b/.test(selector)) continue;
    const decls = new Map();
    for (const d of m[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) decls.set(d[1].toLowerCase(), d[2].trim());
    rules.push({ selector, decls });
  }
  return rules;
}

const rules = errorRules(pageCss());

// `var(--token)` -> '--token'; anything else -> null.
const token = (value) => /^var\(\s*(--[\w-]+)\s*\)$/.exec(value ?? '')?.[1] ?? null;

function rule(selector) {
  const r = rules.find((x) => x.selector === selector);
  assert.ok(r, `no rule for ${selector} in the 404 page's styles`);
  return r;
}

test('the 404 page has its own styles', () => {
  for (const s of ['.error-page h1', '.error-page h2', '.error-page p']) {
    assert.ok(token(rule(s).decls.get('color')), `${s} sets no colour token`);
  }
  assert.ok(rules.some((r) => /\.btn-secondary\b/.test(r.selector)), 'no rule for the secondary button');
});

test('the 404 page styles name no colour directly', () => {
  const literal = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b(white|black|gr[ae]y)\b/i;
  for (const { selector, decls } of rules) {
    for (const [prop, value] of decls) {
      assert.doesNotMatch(value, literal, `${selector} { ${prop}: ${value} } hard-codes a colour`);
    }
  }
});

test('the 404 page fades no text with opacity', () => {
  for (const { selector, decls } of rules) {
    assert.ok(!decls.has('opacity'), `${selector} sets opacity: ${decls.get('opacity')}`);
  }
});

test('every button rule that sets a colour also sets the background it sits on', () => {
  for (const { selector, decls } of rules.filter((r) => /\.btn\b/.test(r.selector))) {
    assert.equal(decls.has('color'), decls.has('background-color'),
      `${selector} sets only one of color / background-color`);
  }
});

// [{ what, fg, bgs, min }] — every foreground/background token pair the styles produce.
function pairs() {
  const out = [];
  for (const { selector, decls } of rules) {
    const bgValue = decls.get('background-color');
    const bgs = bgValue && bgValue !== 'transparent' ? [token(bgValue)] : SURFACES;
    if (decls.has('color')) {
      const fg = token(decls.get('color'));
      assert.ok(fg && bgs.every(Boolean), `${selector}: colours must be var(--token)`);
      out.push({ what: `${selector} text`, fg, bgs, min: selector === '.error-page h1' ? LARGE : AA });
    }
    const outline = decls.get('outline') ?? decls.get('outline-color');
    if (outline && outline !== 'none') {
      const fg = /var\(\s*(--[\w-]+)\s*\)/.exec(outline)?.[1];
      assert.ok(fg, `${selector}: outline colour must be var(--token)`);
      out.push({ what: `${selector} outline`, fg, bgs: SURFACES, min: LARGE });
    }
  }
  return out;
}

test('the buttons show keyboard focus', () => {
  assert.ok(pairs().some((p) => p.what.endsWith('outline') && /\.btn\b.*:focus-visible/.test(p.what)),
    'no :focus-visible outline for the 404 buttons');
});

for (const [name, theme] of THEMES) {
  test(`${name}: the 404 page's colour pairs meet their contrast`, () => {
    const found = pairs();
    assert.ok(found.length >= 6, `only ${found.length} colour pairs found`);
    for (const { what, fg, bgs, min } of found) {
      for (const bg of bgs) {
        const a = theme.get(fg);
        const b = theme.get(bg);
        assert.ok(a && b, `${fg} or ${bg} missing from the ${name} theme`);
        const ratio = contrast(a, b);
        assert.ok(ratio >= min, `${what}: ${fg} ${a} on ${bg} ${b} is ${ratio.toFixed(2)}:1, below ${min}:1`);
      }
    }
  });
}
