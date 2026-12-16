// Labels on gold fills and on the project badges meet WCAG AA (4.5:1).
// Run: node --test '.github/scripts/contrast-test/*.test.mjs'
//
// - --color-on-accent (the dark label used on gold) reaches 4.5:1 on --color-accent
//   and on its hover fill --color-accent-dark, in the light theme, the toggled dark
//   theme and the system dark theme, and is the same value in all three.
// - Every rule in assets/css that fills with gold and sets a text colour passes in
//   every theme. Gold buttons that are links need their own :hover colour, or the
//   site-wide a:hover turns their label gold. Their visited, focus and active
//   states keep the base label.
// - Each project badge's text passes on its fill, and the plate keyline
//   (.ph-key--*) keeps the badge's fill.
// Not covered: gold as text or border colour, and the share buttons in post.css
// (changed by another PR).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { THEMES, contrast } from './wcag.mjs';

const AA = 4.5;
const cssDir = new URL('../../../assets/css/', import.meta.url);
const read = (name) => readFileSync(new URL(name, cssDir), 'utf8');

// [{ file, selector, decls: Map(property -> value) }], one entry per selector in a list.
function rules(file) {
  const out = [];
  const css = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const decls = new Map();
    for (const d of m[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) decls.set(d[1].toLowerCase(), d[2].trim());
    for (const selector of m[1].split(',')) out.push({ file, selector: selector.trim(), decls });
  }
  return out;
}

const allRules = readdirSync(cssDir).filter((f) => f.endsWith('.css')).flatMap(rules);
const NAMED = { white: '#ffffff', black: '#000000' };

// A colour value in a theme: var(--token[, fallback]) -> the theme's token, else the literal.
function resolve(value, theme) {
  const v = value.trim().toLowerCase();
  const ref = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)$/.exec(v);
  if (ref) {
    const t = theme.get(ref[1]);
    assert.ok(t, `${ref[1]} is not defined in the theme`);
    return t;
  }
  if (NAMED[v]) return NAMED[v];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v);
  assert.ok(hex, `cannot resolve colour ${value}`);
  return hex[1].length === 3 ? `#${[...hex[1]].map((c) => c + c).join('')}` : v;
}

const fill = (decls) => decls.get('background-color') ?? decls.get('background');
const isGold = (value) => /^var\(\s*--color-accent(-dark|-light)?\s*[,)]/.test(value ?? '');
const outOfScope = (selector) => /\.share-btn\b/.test(selector);

const goldRules = allRules.filter((r) => isGold(fill(r.decls)) && !outOfScope(r.selector));

test('--color-on-accent is one value in all three themes', () => {
  const values = THEMES.map(([, theme]) => theme.get('--color-on-accent'));
  assert.ok(values.every(Boolean), '--color-on-accent missing from a theme block');
  assert.equal(new Set(values).size, 1, `--color-on-accent differs between themes: ${values.join(', ')}`);
});

for (const [name, theme] of THEMES) {
  for (const surface of ['--color-accent', '--color-accent-dark']) {
    test(`${name}: --color-on-accent on ${surface} meets AA (${AA}:1)`, () => {
      const fg = theme.get('--color-on-accent');
      const bg = theme.get(surface);
      assert.ok(fg && bg, `--color-on-accent or ${surface} missing from the ${name} theme`);
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= AA, `${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
    });
  }
}

test('the gold buttons, selection and skip link are all found', () => {
  const selectors = goldRules.map((r) => r.selector);
  for (const s of ['.resume-btn', '.resume-btn:hover', '.book-buy-btn', '.book-buy-btn:hover',
    '.project-link', '.project-link:hover', '::selection', '.skip-link']) {
    assert.ok(selectors.includes(s), `no gold-filled rule for ${s}`);
  }
});

for (const [name, theme] of THEMES) {
  test(`${name}: text on every gold fill meets AA (${AA}:1)`, () => {
    for (const { file, selector, decls } of goldRules) {
      if (!decls.has('color')) {
        // Only decorative shapes (empty generated content) may leave the label colour unset.
        assert.match(decls.get('content') ?? '', /^(''|"")$/, `${file} ${selector} fills with gold but sets no text colour`);
        continue;
      }
      const fg = resolve(decls.get('color'), theme);
      const bg = resolve(fill(decls), theme);
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= AA, `${file} ${selector}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
    }
  });
}

// a:hover (0,1,1) outranks a single-class rule, so each gold link needs its own :hover colour.
for (const [name, theme] of THEMES) {
  test(`${name}: gold link buttons keep a readable label on hover`, () => {
    for (const base of ['.resume-btn', '.book-buy-btn', '.project-link', '.skip-link']) {
      const baseRule = goldRules.find((r) => r.selector === base);
      const hover = allRules.find((r) => r.selector === `${base}:hover` && r.decls.has('color'));
      assert.ok(hover, `${base}:hover sets no colour, so a:hover turns the label gold`);
      const fg = resolve(hover.decls.get('color'), theme);
      const bg = resolve(fill(hover.decls) ?? fill(baseRule.decls), theme);
      const ratio = contrast(fg, bg);
      assert.ok(ratio >= AA, `${base}:hover: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
    }
  });
}

// Visited, focused and pressed gold links keep the base label: no site-wide link-state
// colour that would outrank them, and any state rule of their own must pass.
test('no site-wide visited, focus or active link colour', () => {
  for (const { file, selector, decls } of allRules) {
    if (/(^|\s)a:(visited|focus|focus-visible|active)$/.test(selector) && decls.has('color')) {
      assert.fail(`${file} ${selector} sets a colour that would reach the gold buttons`);
    }
  }
});

for (const [name, theme] of THEMES) {
  test(`${name}: gold link buttons keep a readable label when visited, focused or pressed`, () => {
    for (const base of ['.resume-btn', '.book-buy-btn', '.project-link', '.skip-link']) {
      const baseRule = goldRules.find((r) => r.selector === base);
      const states = allRules.filter((r) => r.selector.startsWith(`${base}:`) && !r.selector.endsWith(':hover'));
      for (const { file, selector, decls } of states.filter((r) => r.decls.has('color'))) {
        const fg = resolve(decls.get('color'), theme);
        const bg = resolve(fill(decls) ?? fill(baseRule.decls), theme);
        const ratio = contrast(fg, bg);
        assert.ok(ratio >= AA, `${file} ${selector}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
      }
    }
  });
}

const projectRules = rules('projects.css');
const badges = projectRules.filter((r) => /^\.badge-[\w-]+$/.test(r.selector));

test('every project badge style is checked', () => {
  const names = badges.map((r) => r.selector).sort();
  assert.deepEqual(names, ['.badge-live', '.badge-research', '.badge-soon', '.badge-tool', '.badge-wip']);
});

for (const { selector, decls } of badges) {
  test(`${selector}: text on its fill meets AA (${AA}:1)`, () => {
    // Badge colours are fixed, so any theme gives the same result.
    const theme = THEMES[0][1];
    const fg = resolve(decls.get('color'), theme);
    const bg = resolve(decls.get('background-color'), theme);
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= AA, `${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${AA}:1`);
  });

  test(`${selector}: the plate keyline matches the badge fill`, () => {
    const key = projectRules.find((r) => r.selector === selector.replace('.badge-', '.ph-key--'));
    assert.ok(key, `no keyline rule for ${selector}`);
    assert.equal(key.decls.get('fill').toLowerCase(), decls.get('background-color').toLowerCase());
  });
}
