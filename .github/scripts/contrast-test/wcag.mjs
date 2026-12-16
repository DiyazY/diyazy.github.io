// WCAG 2.1 contrast helpers and the theme blocks of assets/css/variables.css, shared
// by the *.test.mjs files in this folder. (Kept out of a .test.mjs file so importing
// them does not register another file's tests.)
import { readFileSync } from 'node:fs';

export const variablesCss = readFileSync(new URL('../../../assets/css/variables.css', import.meta.url), 'utf8');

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

// Light theme, dark theme set by the toggle, dark theme picked by the system preference.
export const THEMES = [
  ['light', block(variablesCss, ':root {')],
  ['dark (toggle)', block(variablesCss, '[data-theme="dark"] {')],
  ['dark (system)', block(variablesCss, ':root:not([data-theme="light"]) {')],
];
