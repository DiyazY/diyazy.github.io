// Every link and button on every built page has a name, or a screen reader
// says only "button" or "link".
import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { test, expect, SITE } from './fixtures.mjs';

const PAGES = readdirSync(SITE, { recursive: true })
  .filter((f) => f.endsWith('.html'))
  .map((f) => '/' + f.split(sep).join('/'))
  .sort();

test('every link and button on every page has a name', async ({ page }) => {
  test.setTimeout(120_000);
  expect(PAGES.length).toBeGreaterThan(10);
  const unnamed = [];
  for (const path of PAGES) {
    await page.goto(path);
    // Playwright's own accessible names; hidden elements are left out.
    for (const role of ['button', 'link']) {
      for (const el of await page.getByRole(role, { name: /^\s*$/ }).all()) {
        unnamed.push(`${path}: ${await el.evaluate((n) => n.outerHTML.slice(0, 120))}`);
      }
    }
  }
  expect(unnamed).toEqual([]);
});
