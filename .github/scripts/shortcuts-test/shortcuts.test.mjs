// Unit tests for assets/js/shortcuts.js (no DOM: events are plain objects).
// Run: node --test '.github/scripts/shortcuts-test/*.test.mjs'
import test from 'node:test';
import assert from 'node:assert/strict';
import { isSearchShortcut, postStep } from '../../../assets/js/shortcuts.js';

// An element that sits inside the given tags, e.g. el('SPAN', 'pre').
const el = (tagName, ...inside) => ({
  tagName,
  closest: (selector) =>
    selector.split(', ').some(s => inside.includes(s)) ? {} : null,
});
const press = (key, rest = {}) => ({ key, target: el('BODY'), ...rest });

test('plain arrows step between posts', () => {
  assert.equal(postStep(press('ArrowLeft')), -1);
  assert.equal(postStep(press('ArrowRight')), 1);
  assert.equal(postStep(press('ArrowUp')), 0);
  assert.equal(postStep(press('/')), 0);
});

test('a plain "/" opens search, with Shift too (Finnish, German keyboards)', () => {
  assert.equal(isSearchShortcut(press('/')), true);
  assert.equal(isSearchShortcut(press('/', { shiftKey: true })), true);
  assert.equal(isSearchShortcut(press('a')), false);
});

// Alt+Left is Back on Windows and Linux, Cmd+Left on macOS.
test('browser shortcuts are left alone', () => {
  for (const mod of ['altKey', 'metaKey', 'ctrlKey']) {
    assert.equal(postStep(press('ArrowLeft', { [mod]: true })), 0, mod);
    assert.equal(postStep(press('ArrowRight', { [mod]: true })), 0, mod);
    assert.equal(isSearchShortcut(press('/', { [mod]: true })), false, mod);
  }
  assert.equal(postStep(press('ArrowLeft', { shiftKey: true })), 0);
});

test('keys typed in a field stay in the field', () => {
  const fields = [
    el('INPUT'), el('TEXTAREA'), el('SELECT'),
    { ...el('DIV'), isContentEditable: true },
  ];
  for (const target of fields) {
    assert.equal(isSearchShortcut(press('/', { target })), false, target.tagName);
    assert.equal(postStep(press('ArrowLeft', { target })), 0, target.tagName);
  }
});

test('arrows scroll a focused code block or table instead of leaving', () => {
  assert.equal(postStep(press('ArrowRight', { target: el('PRE', 'pre') })), 0);
  assert.equal(postStep(press('ArrowRight', { target: el('A', 'table') })), 0);
  assert.equal(postStep(press('ArrowRight', { target: el('A') })), 1);
});

test('a handled or composing key press is ignored', () => {
  assert.equal(postStep(press('ArrowLeft', { defaultPrevented: true })), 0);
  assert.equal(isSearchShortcut(press('/', { isComposing: true })), false);
});
